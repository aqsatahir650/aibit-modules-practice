import { api } from '../services/apiClient'

export const PENDING_RECOVERY_FLAG_KEY = 'pendingPasswordRecoveryActive'
export const PASSWORD_RESET_EMAIL_KEY = 'passwordResetEmail'
export const API_RESET_TOKEN_KEY = 'api_reset_token'
export const PASSWORD_RESET_COOLDOWN_UNTIL_KEY = 'passwordResetCooldownUntil'

let recoveryInitPromise = null

const getResetToken = () => sessionStorage.getItem(API_RESET_TOKEN_KEY)

const setResetToken = (token) => {
  if (token) sessionStorage.setItem(API_RESET_TOKEN_KEY, token)
}

export const markPasswordRecoveryPending = () => {
  sessionStorage.setItem(PENDING_RECOVERY_FLAG_KEY, 'true')
}

export const clearPasswordRecoveryPending = () => {
  sessionStorage.removeItem(PENDING_RECOVERY_FLAG_KEY)
  sessionStorage.removeItem(PASSWORD_RESET_EMAIL_KEY)
  sessionStorage.removeItem(API_RESET_TOKEN_KEY)
  sessionStorage.removeItem(PASSWORD_RESET_COOLDOWN_UNTIL_KEY)
}

export const hasPendingPasswordRecovery = () => ({
  flag: sessionStorage.getItem(PENDING_RECOVERY_FLAG_KEY) === 'true',
})

export const isVerifyResetCodePath = (pathname = window.location.pathname) =>
  pathname === '/verify-reset-code'

const cleanRecoveryUrl = () => {
  const url = new URL(window.location.href)
  window.history.replaceState({}, document.title, url.pathname)
}

const mapRecoveryError = (error) => {
  const msg = (error?.message || '').toLowerCase()
  if (msg.includes('expired') || msg.includes('invalid')) {
    return 'This reset link has expired. Please request a new password reset.'
  }
  return error?.message || 'Invalid or expired reset link. Please request a new password reset.'
}

const tokenFromLocation = () => {
  const url = new URL(window.location.href)
  const fromQuery =
    url.searchParams.get('token') ||
    url.searchParams.get('reset_token') ||
    url.searchParams.get('token_hash') ||
    url.searchParams.get('code')
  if (fromQuery) return fromQuery

  const hash = window.location.hash
  if (!hash) return null
  const hashParams = new URLSearchParams(hash.startsWith('#') ? hash.substring(1) : hash)
  return (
    hashParams.get('token') ||
    hashParams.get('reset_token') ||
    hashParams.get('access_token') ||
    null
  )
}

/**
 * Establish a recovery session from the URL or stored API reset token.
 */
export const establishPasswordRecoverySession = async () => {
  if (recoveryInitPromise) return recoveryInitPromise

  recoveryInitPromise = (async () => {
    const fromUrl = tokenFromLocation()
    if (fromUrl) {
      setResetToken(fromUrl)
      markPasswordRecoveryPending()
      cleanRecoveryUrl()
      return { success: true }
    }

    if (getResetToken()) {
      markPasswordRecoveryPending()
      return { success: true }
    }

    return {
      success: false,
      error: 'Invalid or expired reset link. Please request a new password reset.',
    }
  })()

  return recoveryInitPromise
}

export const isResetPasswordPath = (pathname = window.location.pathname) =>
  pathname === '/reset-password' || pathname === '/resetpassword'

export const isRecoveryAuthPath = (pathname = window.location.pathname) =>
  isResetPasswordPath(pathname) || isVerifyResetCodePath(pathname)

const mapOtpError = (error) => {
  const msg = (error?.message || '').toLowerCase()
  if (msg.includes('expired') || msg.includes('invalid') || msg.includes('otp')) {
    return 'Invalid or expired code. Please request a new reset email and try again.'
  }
  return error?.message || 'Could not verify the code. Please try again.'
}

/** Store the reset token after verifying OTP (same flow as mobile app). */
export const verifyRecoveryOtp = async (email, token) => {
  if (!email?.trim() || !token?.trim()) {
    return { success: false, error: 'Email and reset code are required.' }
  }

  const digits = String(token).replace(/\D/g, '')
  if (digits.length < 6) {
    return { success: false, error: 'The code should be at least 6 digits.' }
  }

  try {
    const result = await api.verifyResetOtp(email.trim().toLowerCase(), digits)
    const resetToken = result?.resetToken || digits
    setResetToken(resetToken)
    markPasswordRecoveryPending()
    return { success: true, resetToken }
  } catch (error) {
    return { success: false, error: mapOtpError(error) }
  }
}

export const hasActiveRecoverySession = async () => {
  const pending = hasPendingPasswordRecovery()
  return Boolean(pending.flag && getResetToken())
}

export const requestPasswordReset = async (email) => {
  const data = await api.forgotPassword(String(email || '').trim().toLowerCase())
  if (data?.resetToken) setResetToken(data.resetToken)
  return data
}

export const completePasswordReset = async (password, token) => {
  const value = token || getResetToken()
  if (!value) throw new Error('Reset token is missing. Please request a new password reset.')
  const data = await api.resetPassword(value, password)
  sessionStorage.removeItem(API_RESET_TOKEN_KEY)
  return data
}
