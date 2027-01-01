import React, { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { resetPasswordWeb } from '../services/authService'
import { formatAuthDuration, getAuthEmailPolicy } from '../services/authEmailPolicy'
import { verifyRecoveryOtp, PASSWORD_RESET_EMAIL_KEY, PASSWORD_RESET_COOLDOWN_UNTIL_KEY } from '../utils/passwordRecovery'

const getRemainingCooldown = () => {
  try {
    const raw = sessionStorage.getItem(PASSWORD_RESET_COOLDOWN_UNTIL_KEY)
    if (!raw) return 0
    const until = parseInt(raw, 10)
    if (isNaN(until)) return 0
    return Math.max(0, Math.ceil((until - Date.now()) / 1000))
  } catch {
    return 0
  }
}

const persistCooldownUntil = (seconds) => {
  const sec = Math.max(0, Number(seconds) || 0)
  if (sec > 0) {
    try {
      sessionStorage.setItem(
        PASSWORD_RESET_COOLDOWN_UNTIL_KEY,
        String(Date.now() + sec * 1000)
      )
    } catch {
      // ignore
    }
  } else {
    try {
      sessionStorage.removeItem(PASSWORD_RESET_COOLDOWN_UNTIL_KEY)
    } catch {
      // ignore
    }
  }
  return sec
}

const VerifyResetCode = () => {
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [loading, setLoading] = useState(false)
  const [resending, setResending] = useState(false)
  const [error, setError] = useState('')
  const [resendMessage, setResendMessage] = useState('')
  const [policy, setPolicy] = useState(null)
  const [cooldown, setCooldown] = useState(() => {
    const remaining = getRemainingCooldown()
    if (remaining > 0) return remaining
    if (typeof location.state?.cooldownSeconds === 'number') {
      const sec = Math.max(0, location.state.cooldownSeconds)
      if (sec > 0) persistCooldownUntil(sec)
      return sec
    }
    if (location.state?.notice) {
      const match = location.state.notice.match(/wait (\d+) seconds/i)
      if (match) {
        const sec = parseInt(match[1], 10)
        persistCooldownUntil(sec)
        return sec
      }
    }
    return 0
  })

  useEffect(() => {
    let cancelled = false
    getAuthEmailPolicy().then((p) => {
      if (cancelled) return
      setPolicy(p)
      const remaining = getRemainingCooldown()
      if (remaining > 0) {
        setCooldown(remaining)
        return
      }
      if (location.state?.email && !location.state?.notice && !sessionStorage.getItem(PASSWORD_RESET_COOLDOWN_UNTIL_KEY)) {
        const defaultSec = Math.max(0, Number(p.resendCooldownSeconds) || 60)
        persistCooldownUntil(defaultSec)
        setCooldown(defaultSec)
      }
    })
    return () => {
      cancelled = true
    }
  }, [location.state])

  useEffect(() => {
    let timer
    if (cooldown > 0) {
      timer = setTimeout(() => {
        const remaining = getRemainingCooldown()
        setCooldown(remaining)
        if (remaining <= 0) {
          try {
            sessionStorage.removeItem(PASSWORD_RESET_COOLDOWN_UNTIL_KEY)
          } catch {
            // ignore
          }
        }
      }, 1000)
    }
    return () => clearTimeout(timer)
  }, [cooldown])

  useEffect(() => {
    const fromState = location.state?.email
    const fromStorage = sessionStorage.getItem(PASSWORD_RESET_EMAIL_KEY)
    const resolved = (fromState || fromStorage || '').trim().toLowerCase()
    if (resolved) {
      setEmail(resolved)
      sessionStorage.setItem(PASSWORD_RESET_EMAIL_KEY, resolved)
      const remaining = getRemainingCooldown()
      if (remaining > 0) {
        setCooldown(remaining)
      } else if (location.state?.notice) {
        setResendMessage(location.state.notice)
        const match = location.state.notice.match(/wait (\d+) seconds/i)
        if (match) {
          const sec = parseInt(match[1], 10)
          persistCooldownUntil(sec)
          setCooldown(sec)
        }
      } else if (typeof location.state?.cooldownSeconds === 'number' && !sessionStorage.getItem(PASSWORD_RESET_COOLDOWN_UNTIL_KEY)) {
        const sec = Math.max(0, location.state.cooldownSeconds)
        persistCooldownUntil(sec)
        setCooldown(sec)
      }
    } else {
      navigate('/', { replace: true })
    }
  }, [location.state, navigate])

  const defaultCooldown = Math.max(0, Number(policy?.resendCooldownSeconds) || 60)
  const expiresLabel = formatAuthDuration(
    policy?.passwordResetOtpTtlSeconds || 7_200,
  )

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setResendMessage('')

    const trimmed = code.replace(/\s/g, '')
    if (!trimmed) {
      setError('Please enter the code from your email.')
      return
    }
    if (trimmed.length < 6) {
      setError('The code should be 6 digits.')
      return
    }

    setLoading(true)
    try {
      const result = await verifyRecoveryOtp(email, trimmed)
      if (!result.success) {
        setError(result.error)
        return
      }
      try {
        sessionStorage.removeItem(PASSWORD_RESET_COOLDOWN_UNTIL_KEY)
      } catch {
        // ignore
      }
      navigate('/reset-password', { replace: true })
    } catch (err) {
      setError(err?.message || 'Something went wrong. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  const handleResend = async () => {
    if (cooldown > 0) return
    setError('')
    setResendMessage('')
    setResending(true)
    try {
      const attempt = async () => resetPasswordWeb(email)
      let result = await attempt()

      // FE timer can end a second before the server window — retry once after short wait.
      if (
        !result.success &&
        result.cooldownSeconds &&
        result.cooldownSeconds > 0 &&
        result.cooldownSeconds <= 2
      ) {
        await new Promise((r) => setTimeout(r, result.cooldownSeconds * 1000 + 150))
        result = await attempt()
      }

      if (result.success) {
        setCode('')
        setResendMessage('A new reset code was sent to your email. Use the latest code only.')
        const sec = result.cooldownSeconds || defaultCooldown
        persistCooldownUntil(sec)
        setCooldown(sec)
      } else if (result.cooldownSeconds) {
        persistCooldownUntil(result.cooldownSeconds)
        setCooldown(result.cooldownSeconds)
        setError(
          result.error ||
            `Please wait ${result.cooldownSeconds}s before requesting another code.`,
        )
      } else {
        const match = result.error?.match(/wait (\d+) seconds/i)
        if (match) {
          const sec = parseInt(match[1], 10)
          persistCooldownUntil(sec)
          setCooldown(sec)
          setError(result.error)
        } else {
          setError(result.error || 'Failed to resend code.')
        }
      }
    } catch {
      setError('An unexpected error occurred. Please try again.')
    } finally {
      setResending(false)
    }
  }

  if (!email) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <i className="fas fa-spinner fa-spin text-4xl text-primary"></i>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50 pt-20 pb-12">
      <div className="max-w-md mx-auto px-4 sm:px-6">
        <div className="bg-white rounded-xl shadow-lg p-6 sm:p-8">
          <div className="mb-6">
            <button
              onClick={() => navigate(-1)}
              className="inline-flex items-center text-primary hover:text-purple-700 transition mb-4"
            >
              <i className="fas fa-arrow-left mr-2"></i>
              Go Back
            </button>
            <div className="text-center">
              <div className="w-16 h-16 bg-primary/10 rounded-full flex items-center justify-center mx-auto mb-4">
                <i className="fas fa-envelope-open-text text-primary text-2xl"></i>
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 mb-2">
                Enter reset code
              </h1>
              <p className="text-sm text-gray-600">
                We sent a 6-digit code to{' '}
                <span className="font-semibold text-gray-900">{email}</span>
              </p>
              <p className="text-xs text-gray-500 mt-1">
                Code expires in {expiresLabel}.
              </p>
              <p className="text-xs text-amber-700 bg-amber-50 rounded-md py-1.5 px-3 mt-2 inline-block border border-amber-200">
                <i className="fas fa-info-circle mr-1.5"></i>
                Cannot find the email? Please check your <strong>Spam or Junk folder</strong>.
              </p>
            </div>
          </div>

          {error && (
            <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg">
              <div className="flex items-center">
                <i className="fas fa-exclamation-circle text-red-600 mr-2"></i>
                <p className="text-red-600 text-sm">{error}</p>
              </div>
            </div>
          )}

          {resendMessage && (
            <div className="mb-4 p-3 bg-green-50 border border-green-200 rounded-lg">
              <div className="flex items-center">
                <i className="fas fa-check-circle text-green-600 mr-2"></i>
                <p className="text-green-700 text-sm">{resendMessage}</p>
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Reset code
              </label>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
                placeholder="000000"
                disabled={loading}
                className="w-full px-4 py-3 border border-gray-300 rounded-lg text-center text-2xl tracking-[0.4em] focus:ring-2 focus:ring-primary focus:border-transparent disabled:opacity-50"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-secondary text-white py-3 rounded-lg hover:bg-gray-800 transition text-base font-semibold disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              {loading ? (
                <>
                  <i className="fas fa-spinner fa-spin"></i>
                  <span>Verifying...</span>
                </>
              ) : (
                'Verify code'
              )}
            </button>
          </form>

          <button
            type="button"
            onClick={handleResend}
            disabled={resending || cooldown > 0}
            className="w-full mt-3 text-primary hover:underline text-sm font-medium disabled:opacity-50 disabled:hover:no-underline disabled:cursor-not-allowed"
          >
            {resending
              ? 'Sending new code...'
              : cooldown > 0
                ? `Request new code in ${cooldown}s`
                : 'Request a new code'}
          </button>
        </div>
      </div>
    </div>
  )
}

export default VerifyResetCode
