import React, { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { validateEmail } from '../utils/validation'
import { resetPasswordWeb } from '../services/authService'
import { PASSWORD_RESET_EMAIL_KEY, PASSWORD_RESET_COOLDOWN_UNTIL_KEY } from '../utils/passwordRecovery'
import AlertModal from './AlertModal'

/**
 * @param {object} props
 * @param {() => void} props.onClose
 * @param {() => void} [props.onBackToLogin]
 * @param {string} [props.lockedEmail] Prefill + lock email (logged-in Settings path)
 */
const ForgotPasswordModal = ({ onClose, onBackToLogin, lockedEmail = '' }) => {
  const navigate = useNavigate()
  const locked = Boolean(String(lockedEmail || '').trim())
  const [email, setEmail] = useState(() => String(lockedEmail || '').trim().toLowerCase())
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [alert, setAlert] = useState({
    show: false,
    type: 'error',
    title: '',
    message: '',
  })

  useEffect(() => {
    if (locked) {
      setEmail(String(lockedEmail).trim().toLowerCase())
    }
  }, [locked, lockedEmail])

  const handleChange = (e) => {
    if (locked) return
    setEmail(e.target.value)
    if (error) {
      setError('')
    }
  }

  const goToVerify = (trimmedEmail, extra = {}) => {
    sessionStorage.setItem(PASSWORD_RESET_EMAIL_KEY, trimmedEmail)
    const cd =
      typeof extra.cooldownSeconds === 'number' && extra.cooldownSeconds > 0
        ? extra.cooldownSeconds
        : 60
    sessionStorage.setItem(
      PASSWORD_RESET_COOLDOWN_UNTIL_KEY,
      String(Date.now() + cd * 1000)
    )
    onClose()
    navigate('/verify-reset-code', {
      state: {
        email: trimmedEmail,
        ...extra,
      },
    })
  }

  const handleSubmit = async (e) => {
    e.preventDefault()

    const emailValidation = validateEmail(email)
    if (!emailValidation.isValid) {
      setAlert({
        show: true,
        type: 'warning',
        title: 'Invalid Email',
        message: emailValidation.message || 'Please enter a valid email.',
      })
      return
    }

    setLoading(true)
    setError('')

    try {
      const trimmedEmail = email.trim().toLowerCase()
      const result = await resetPasswordWeb(trimmedEmail)

      if (result.success) {
        goToVerify(trimmedEmail, {
          cooldownSeconds: result.cooldownSeconds ?? null,
        })
      } else {
        const msg = result.error || 'Failed to send reset email'
        if (/wait (\d+) seconds/i.test(msg)) {
          goToVerify(trimmedEmail, {
            notice: msg,
            cooldownSeconds: result.cooldownSeconds ?? null,
          })
          return
        }

        const notRegistered =
          /not registered|not found|no account|does not exist/i.test(msg)
        setAlert({
          show: true,
          type: 'error',
          title: notRegistered ? 'Email Not Found' : 'Unable to Send Code',
          message: notRegistered
            ? 'This email is not registered. Please enter a valid email.'
            : msg,
        })
      }
    } catch (err) {
      console.error('Password reset error:', err)
      setAlert({
        show: true,
        type: 'error',
        title: 'Error',
        message: 'An unexpected error occurred. Please try again.',
      })
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
      <div
        className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4"
        onClick={() => {
          if (loading) return
          onClose()
        }}
        role="presentation"
      >
        <div
          className="bg-white rounded-xl max-w-md w-full p-6 sm:p-8 max-h-[90vh] overflow-y-auto"
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
        >
          <div className="flex justify-between items-start mb-6">
            <div className="flex-1">
              <h2 className="text-2xl sm:text-3xl font-bold">
                {locked ? 'Reset your password' : 'Forgot Password?'}
              </h2>
              <p className="text-sm text-gray-600 mt-1">
                {locked
                  ? "We'll email a 6-digit code to your account. After you reset, you'll sign in again."
                  : "Enter your email and we'll send a 6-digit reset code."}
              </p>
            </div>
            <button onClick={onClose} className="text-gray-500 hover:text-gray-700 ml-4">
              <i className="fas fa-times text-xl"></i>
            </button>
          </div>

          <form onSubmit={handleSubmit}>
            {error && (
              <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg">
                <div className="flex items-start">
                  <i className="fas fa-exclamation-circle text-red-600 mr-2 mt-0.5"></i>
                  <div className="flex-1">
                    <p className="text-red-600 text-sm font-medium">{error}</p>
                  </div>
                </div>
              </div>
            )}
            <div className="mb-6">
              <label className="block text-sm font-bold text-gray-700 mb-2">
                Email
              </label>
              <input
                type="email"
                name="email"
                value={email}
                onChange={handleChange}
                required
                placeholder="Enter your email"
                readOnly={locked}
                disabled={loading}
                aria-readonly={locked || undefined}
                className={`w-full px-4 py-3 border rounded-lg outline-none focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent disabled:opacity-70 disabled:cursor-not-allowed ${
                  locked ? 'bg-gray-100 text-gray-700 cursor-not-allowed' : ''
                } ${error ? 'border-red-500' : 'border-gray-300'}`}
              />
              {locked && (
                <p className="text-xs text-gray-500 mt-2">
                  Code will be sent to this email only.
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full brand-btn py-3 rounded-lg shadow-sm transition text-base sm:text-lg font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? (
                <span className="flex items-center justify-center">
                  <i className="fas fa-spinner fa-spin mr-2"></i>
                  Sending...
                </span>
              ) : (
                'Send reset code'
              )}
            </button>
          </form>

          <div className="mt-6 text-center">
            {locked ? (
              <button
                type="button"
                onClick={onClose}
                className="brand-link text-primary hover:underline text-sm sm:text-base"
              >
                <i className="fas fa-arrow-left mr-2"></i>
                Back to Settings
              </button>
            ) : (
              <button
                type="button"
                onClick={onBackToLogin}
                className="brand-link text-primary hover:underline text-sm sm:text-base"
              >
                <i className="fas fa-arrow-left mr-2"></i>
                Back to Sign In
              </button>
            )}
          </div>
        </div>
      </div>

      <AlertModal
        show={alert.show}
        type={alert.type}
        title={alert.title}
        message={alert.message}
        onConfirm={() => setAlert((prev) => ({ ...prev, show: false }))}
      />
    </>
  )
}

export default ForgotPasswordModal
