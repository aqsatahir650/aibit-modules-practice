import React, { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import AlertModal from './AlertModal'
import { validateEmail } from '../utils/validation'
import { useSolutionConfig } from '../contexts/SolutionConfigContext'
import { api, clearApiTokens } from '../services/apiClient'
import { useAuth } from '../hooks/useAuth'
import { clearBookingLocalState } from '../utils/clearBookingLocalState'

const DeleteAccountPage = () => {
  const { business } = useSolutionConfig()
  const appName = business?.businessName || 'Salon'
  const navigate = useNavigate()
  const auth = useAuth()
  const user = auth?.user
  const logout = auth?.logout
  const [email, setEmail] = useState(user?.email || '')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [showSuccessModal, setShowSuccessModal] = useState(false)

  const handleSubmit = async (e) => {
    e.preventDefault()
    setFormError('')

    const emailValidation = validateEmail(email.trim())
    if (!emailValidation.isValid) {
      setFormError(emailValidation.message)
      return
    }

    if (!password.trim()) {
      setFormError('Password is required')
      return
    }

    if (password.length < 8) {
      setFormError('Password must be at least 8 characters')
      return
    }

    if (user?.email && email.trim().toLowerCase() !== String(user.email).toLowerCase()) {
      setFormError('Email must match your signed-in account')
      return
    }

    setSubmitting(true)
    try {
      await api.deleteAccount(password)
      clearApiTokens()
      clearBookingLocalState()
      if (typeof logout === 'function') await logout()
      setEmail('')
      setPassword('')
      setShowPassword(false)
      setShowSuccessModal(true)
    } catch (err) {
      setFormError(err?.message || 'Could not delete account. Check your password and try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <div className="relative min-h-screen bg-gray-50 flex flex-col items-center justify-center px-4 py-8">
        <Link
          to="/"
          className="absolute top-6 left-4 sm:left-6 inline-flex items-center text-primary hover:text-purple-700 transition text-sm"
        >
          <i className="fas fa-arrow-left mr-2"></i>
          Back to Home
        </Link>

        <div className="w-full max-w-md bg-white rounded-2xl shadow-sm border border-gray-100 p-6 sm:p-8">
          <h1 className="text-2xl font-semibold text-gray-900 mb-2">Delete account</h1>
          <p className="text-sm text-gray-600 mb-6">
            Permanently deactivate your {appName} account. This requires your password.
          </p>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                autoComplete="email"
                required
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Password</label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm pr-10"
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-500 text-sm"
                  onClick={() => setShowPassword((v) => !v)}
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
            </div>

            {formError ? <p className="text-sm text-red-600">{formError}</p> : null}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-red-600 text-white py-2.5 text-sm font-medium hover:bg-red-700 disabled:opacity-60"
            >
              {submitting ? 'Deleting…' : 'Delete my account'}
            </button>
          </form>
        </div>
      </div>

      <AlertModal
        show={showSuccessModal}
        type="success"
        title="Account deleted"
        message="Your account has been deactivated. You can close this page."
        onConfirm={() => {
          setShowSuccessModal(false)
          navigate('/')
        }}
      />
    </>
  )
}

export default DeleteAccountPage
