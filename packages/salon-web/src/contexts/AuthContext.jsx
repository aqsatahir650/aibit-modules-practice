import React, { createContext, useState, useEffect, useRef } from 'react'
import {
  signUpWebCustomer,
  signInWebCustomer,
  signInWithGoogleWeb,
  signInWithFacebookWeb,
  signOutWeb,
  resetPasswordWeb,
  updatePasswordWeb,
  getCurrentWebProfile,
  getWebAuthState,
  isWebCustomer,
} from '../services/authService'
import { AUTH_REVISION_KEY, getApiTokens } from '../services/apiClient'
import AgeCompletionModal from '../components/AgeCompletionModal'
import CompleteProfileModal from '../components/CompleteProfileModal'
import { shouldPromptCompleteProfile, isProfileIncomplete, isOAuthUser, getNeedsProfileCompletionFlag, setNeedsProfileCompletionFlag } from '../utils/profileCompleteness'
import { DEMO_AUTH_USER, DEMO_ENABLED_EVENT, DEMO_PROFILE, isDemoMode } from '../utils/demoMode'
import { clearBookingLocalState } from '../utils/clearBookingLocalState'
import { clearAllPackageProfessionalDrafts } from '../utils/packageBookingDraft'
import { clearPendingBookingDraft } from '../utils/pendingBookingDraft'

export const AuthContext = createContext({})

/**
 * Authentication Provider for Web Customers
 * Provides authentication context with strict role separation
 * Only allows users with role = "web_customer"
 */
export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(() => (isDemoMode() ? DEMO_AUTH_USER : null))
  const [session, setSession] = useState(null)
  const [profile, setProfile] = useState(() => (isDemoMode() ? DEMO_PROFILE : null))
  const [loading, setLoading] = useState(() => !isDemoMode())
  const [role, setRole] = useState(() => (isDemoMode() ? 'customer' : null))
  const [showAgeCompletionModal, setShowAgeCompletionModal] = useState(false)
  const [showCompleteProfileModal, setShowCompleteProfileModal] = useState(false)
  // Once we've shown (or user tapped Later) this browser-tab session, don't reopen
  // on tab focus / token refresh. Closing the tab resets this and prompts again.
  const completeProfileHandledThisVisitRef = useRef(false)
  const sessionGenRef = useRef(0)

  const applySession = (payload) => {
    sessionGenRef.current += 1
    // Package pro picks are session UX only — never carry them into a fresh login
    // (including a recreated account that reused the same user id).
    clearAllPackageProfessionalDrafts()
    // Keep only guest→auth handoff drafts; drop stale same-id / prior-session restores.
    try {
      const raw = localStorage.getItem('pendingBookingDraft')
      if (raw) {
        const draft = JSON.parse(raw)
        if (!draft?.awaitingAuth) clearPendingBookingDraft()
      }
    } catch {
      /* ignore */
    }
    setUser(payload.user || null)
    setSession(payload.session || null)
    setProfile(payload.profile || null)
    setRole(payload.role || 'customer')
    setLoading(false)
  }

  // Campaign demo: act as a signed-in "Demo User" without touching Supabase Auth.
  // All writes are intercepted in the service layer, so nothing reaches the database.
  useEffect(() => {
    const syncDemoUser = () => {
      if (isDemoMode()) {
        // Always use the fake demo identity — never mix with a leftover real session
        setUser(DEMO_AUTH_USER)
        setProfile(DEMO_PROFILE)
        setRole('customer')
        setSession(null)
        setLoading(false)
      } else {
        setUser((prev) => (prev?._demo ? null : prev))
        setProfile((prev) => (prev?._demo ? null : prev))
      }
    }

    syncDemoUser()
    window.addEventListener(DEMO_ENABLED_EVENT, syncDemoUser)
    return () => window.removeEventListener(DEMO_ENABLED_EVENT, syncDemoUser)
  }, [])

  // Initialize auth state
  useEffect(() => {
    let mounted = true
    let loadingTimeout = null

    // Safety timeout: ensure loading is always set to false after 5 seconds
    loadingTimeout = setTimeout(() => {
      if (mounted) {
        setLoading(false)
      }
    }, 5000)

    const maybeOpenCompleteProfile = (profileRow, authUser) => {
      if (!authUser || completeProfileHandledThisVisitRef.current) return false

      const incomplete = !profileRow || isProfileIncomplete(profileRow, authUser)
      if (!incomplete) {
        setNeedsProfileCompletionFlag(false)
        return false
      }

      const oauth = isOAuthUser(authUser) || shouldPromptCompleteProfile(profileRow, authUser)
      const flagged = getNeedsProfileCompletionFlag()
      if (!(oauth || flagged)) return false

      setNeedsProfileCompletionFlag(true)
      completeProfileHandledThisVisitRef.current = true
      setShowCompleteProfileModal(true)
      return true
    }

    const fetchProfileInBackground = async (authUser = null, { allowPrompt = false } = {}) => {
      try {
        const p = await getCurrentWebProfile()
        if (!mounted) return
        setProfile(p)

        if (!allowPrompt) return

        if (authUser) maybeOpenCompleteProfile(p, authUser)
      } catch {
        // Profile is optional at bootstrap; auth still proceeds
      }
    }

    const applyAuthenticated = (authState) => {
      setUser(authState.user)
      setSession(authState.session)
      setRole(authState.role || 'customer')
      setProfile(authState.profile)
      setLoading(false)
      fetchProfileInBackground(authState.user, { allowPrompt: true })
    }

    const init = async () => {
      // Demo mode is local-only — skip API session bootstrap
      if (isDemoMode()) {
        if (loadingTimeout) {
          clearTimeout(loadingTimeout)
          loadingTimeout = null
        }
        setLoading(false)
        return
      }

      let leaveLoadingForRetry = false
      try {
        const genAtStart = sessionGenRef.current
        let authState = await getWebAuthState()

        // New tab can race the first tab's token refresh — retry before signing out.
        if (
          (!authState.isAuthenticated || !authState.user) &&
          (authState.transientError || getApiTokens().access || getApiTokens().refresh)
        ) {
          for (let attempt = 0; attempt < 4; attempt += 1) {
            await new Promise((r) => setTimeout(r, 400))
            if (!mounted || sessionGenRef.current !== genAtStart) return
            authState = await getWebAuthState()
            if (authState.isAuthenticated && authState.user) break
            if (!getApiTokens().access && !getApiTokens().refresh) break
          }
        }

        if (!mounted || sessionGenRef.current !== genAtStart) return

        if (authState.isAuthenticated && authState.user) {
          if (loadingTimeout) {
            clearTimeout(loadingTimeout)
            loadingTimeout = null
          }
          applyAuthenticated(authState)
          return
        }

        // Demo mode can be switched on while getSession() is still in flight —
        // don't let the empty session wipe the demo user.
        if (isDemoMode()) {
          setUser(DEMO_AUTH_USER)
          setProfile(DEMO_PROFILE)
          setRole('customer')
          setSession(null)
          return
        }

        if (sessionGenRef.current !== genAtStart) return

        // Tokens still present after retries — schedule one quiet follow-up, keep UI loading.
        if (authState.transientError || getApiTokens().access || getApiTokens().refresh) {
          leaveLoadingForRetry = true
          setTimeout(async () => {
            if (!mounted || sessionGenRef.current !== genAtStart) return
            try {
              const again = await getWebAuthState()
              if (!mounted || sessionGenRef.current !== genAtStart) return
              if (again.isAuthenticated && again.user) {
                applyAuthenticated(again)
                return
              }
            } catch {
              /* ignore */
            } finally {
              if (mounted) setLoading(false)
            }
          }, 800)
          return
        }

        setUser(null)
        setSession(null)
        setProfile(null)
        setRole(null)
      } catch (e) {
        console.error('❌ Auth init error:', e)
      } finally {
        if (mounted && !leaveLoadingForRetry) {
          if (loadingTimeout) {
            clearTimeout(loadingTimeout)
            loadingTimeout = null
          }
          setLoading(false)
        }
      }
    }

    init()

    return () => {
      mounted = false
      if (loadingTimeout) {
        clearTimeout(loadingTimeout)
      }
    }
  }, [])

  // Cross-tab auth: a second login (or logout) in another tab overwrites localStorage
  // tokens. Expire / resync this tab immediately so the previous session cannot linger.
  useEffect(() => {
    if (typeof window === 'undefined') return undefined

    let syncing = false
    const syncFromOtherTab = async () => {
      if (isDemoMode()) return
      if (syncing) return
      syncing = true
      const genAtStart = sessionGenRef.current
      try {
        const tokens = getApiTokens()
        if (!tokens.access && !tokens.refresh) {
          if (sessionGenRef.current !== genAtStart) return
          sessionGenRef.current += 1
          clearBookingLocalState()
          setUser(null)
          setSession(null)
          setProfile(null)
          setRole(null)
          setShowCompleteProfileModal(false)
          setLoading(false)
          try {
            window.dispatchEvent(new CustomEvent('auth_session_expired'))
          } catch {
            /* empty */
          }
          return
        }

        const authState = await getWebAuthState()
        if (sessionGenRef.current !== genAtStart) return

        if (authState?.isAuthenticated && authState.user) {
          applySession(authState)
          return
        }

        // Still have tokens (refresh in progress / transient API error) — do not sign out.
        const tokensAfter = getApiTokens()
        if (authState?.transientError || tokensAfter.access || tokensAfter.refresh) {
          return
        }

        sessionGenRef.current += 1
        setUser(null)
        setSession(null)
        setProfile(null)
        setRole(null)
        setShowCompleteProfileModal(false)
        setLoading(false)
        try {
          window.dispatchEvent(new CustomEvent('auth_session_expired'))
        } catch {
          /* empty */
        }
      } catch (error) {
        console.error('Cross-tab auth sync failed:', error)
      } finally {
        syncing = false
      }
    }

    const onStorage = (event) => {
      // `storage` only fires in *other* tabs — not the tab that wrote the value.
      if (!event) return
      const key = event.key
      if (
        key !== AUTH_REVISION_KEY &&
        key !== 'api_access_token' &&
        key !== 'api_refresh_token' &&
        key !== null
      ) {
        return
      }
      void syncFromOtherTab()
    }

    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  /**
   * Sign up a new web customer
   */
  const signUp = async (userData) => {
    try {
      const result = await signUpWebCustomer(userData)
      return result
    } catch (error) {
      console.error('Sign up error:', error)
      return { success: false, error: error.message || 'Failed to sign up' }
    }
  }

  /**
   * Sign in a web customer
   */
  const signIn = async (email, password) => {
    try {
      const result = await signInWebCustomer(email, password)

      if (result.success) {
        applySession(result)
      }

      return result
    } catch (error) {
      console.error('Sign in error:', error)
      return { success: false, error: error.message || 'Failed to sign in' }
    }
  }

  /**
   * Sign in with Google OAuth
   */
  const signInWithGoogle = async (idToken) => {
    try {
      const result = await signInWithGoogleWeb(idToken)
      if (result.success) {
        applySession(result)
      }
      return result
    } catch (error) {
      console.error('Google sign in error:', error)
      return { success: false, error: error.message || 'Failed to sign in with Google' }
    }
  }

  /**
   * Sign in with Facebook OAuth
   */
  const signInWithFacebook = async () => {
    try {
      const result = await signInWithFacebookWeb()
      if (result.success) {
        applySession(result)
      }
      return result
    } catch (error) {
      console.error('Facebook sign in error:', error)
      return { success: false, error: error.message || 'Failed to sign in with Facebook' }
    }
  }

  /**
   * Sign out current user
   */
  const signOut = async () => {
    // Signing out of the demo ends the session and wipes all demo localStorage
    if (isDemoMode()) {
      const { clearDemoMode } = await import('../utils/demoMode')
      clearDemoMode()
      clearBookingLocalState()
      sessionGenRef.current += 1
      setUser(null)
      setSession(null)
      setProfile(null)
      setRole(null)
      setLoading(false)
      try {
        window.dispatchEvent(new CustomEvent('tts-demo-mode-changed', { detail: { enabled: false } }))
      } catch {
        /* ignore */
      }
      return { success: true }
    }

    try {
      await signOutWeb()

      // Always clear state, even if signOut had an error
      clearBookingLocalState()
      completeProfileHandledThisVisitRef.current = false
      sessionGenRef.current += 1
      setUser(null)
      setSession(null)
      setProfile(null)
      setRole(null)
      setShowCompleteProfileModal(false)
      setLoading(false)

      return { success: true }
    } catch (error) {
      console.error('❌ Sign out error:', error)
      // Still clear state on error
      clearBookingLocalState()
      setUser(null)
      setSession(null)
      setProfile(null)
      setRole(null)
      setLoading(false)
      return { success: false, error: error.message || 'Failed to sign out' }
    }
  }

  /**
   * Reset password
   */
  const resetPassword = async (email) => {
    try {
      const result = await resetPasswordWeb(email)
      return result
    } catch (error) {
      console.error('Reset password error:', error)
      return { success: false, error: error.message || 'Failed to reset password' }
    }
  }

  /**
   * Update password
   */
  const updatePassword = async (newPassword) => {
    try {
      const result = await updatePasswordWeb(newPassword)
      return result
    } catch (error) {
      console.error('Update password error:', error)
      return { success: false, error: error.message || 'Failed to update password' }
    }
  }

  /**
   * Refresh profile data
   */
  const refreshProfile = async () => {
    try {
      if (isDemoMode()) {
        return profile || DEMO_PROFILE
      }

      const userProfile = await getCurrentWebProfile()
      setProfile(userProfile)
      return userProfile
    } catch (error) {
      console.error('Error refreshing profile:', error)
      return null
    }
  }

  /**
   * Handle age completion - refresh profile and close modal
   */
  const handleAgeCompletion = async () => {
    try {
      const userProfile = await getCurrentWebProfile()
      setProfile(userProfile)
      setShowAgeCompletionModal(false)
    } catch (error) {
      console.error('Error refreshing profile after age completion:', error)
      // Still close modal even if refresh fails
      setShowAgeCompletionModal(false)
    }
  }

  const handleCompleteProfile = async (updatedFields = null) => {
    try {
      setNeedsProfileCompletionFlag(false)
      if (updatedFields) {
        setProfile((prev) => (prev ? { ...prev, ...updatedFields } : updatedFields))
      }
      const userProfile = await getCurrentWebProfile()
      if (userProfile) setProfile(userProfile)
      setShowCompleteProfileModal(false)
    } catch (error) {
      console.error('Error refreshing profile after completion:', error)
      setShowCompleteProfileModal(false)
    }
  }

  const handleCompleteProfileLater = () => {
    // Dismiss for this tab visit only; keep persistent flag for close-tab/reopen
    setNeedsProfileCompletionFlag(true)
    completeProfileHandledThisVisitRef.current = true
    setShowCompleteProfileModal(false)
  }

  /**
   * Check if user is web customer
   */
  const checkIsWebCustomer = async () => {
    return await isWebCustomer()
  }

  const value = {
    user,
    session,
    profile,
    role,
    loading,
    isWebCustomer: role === 'customer' || role === 'web_customer',
    showAgeCompletionModal,
    handleAgeCompletion,
    showCompleteProfileModal,
    signUp,
    signIn,
    signInWithGoogle,
    signInWithFacebook,
    signOut,
    resetPassword,
    updatePassword,
    refreshProfile,
    checkIsWebCustomer,
  }

  return (
    <AuthContext.Provider value={value}>
      {children}
      {showCompleteProfileModal && user && (
        <CompleteProfileModal
          user={user}
          profile={profile}
          isOpen={showCompleteProfileModal}
          onComplete={handleCompleteProfile}
          onLater={handleCompleteProfileLater}
        />
      )}
      {showAgeCompletionModal && user && (
        <AgeCompletionModal
          user={user}
          onComplete={handleAgeCompletion}
          isOpen={showAgeCompletionModal}
        />
      )}
    </AuthContext.Provider>
  )
}
