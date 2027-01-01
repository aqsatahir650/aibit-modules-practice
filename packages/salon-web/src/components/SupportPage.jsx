import React, { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { api } from '../services/apiClient'
import { isDemoMode } from '../utils/demoMode'
import { demoAddSupportRequest } from '../utils/demoStore'
import { getSelectedSalonId } from '../utils/salonScope'

const SupportPage = () => {
  const navigate = useNavigate()
  const { user, profile } = useAuth()

  const [note, setNote] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)

  const fields = useMemo(() => {
    const firstName = profile?.first_name || user?.user_metadata?.first_name || ''
    const lastName = profile?.last_name || user?.user_metadata?.last_name || ''
    const email = profile?.email || user?.email || ''
    const phone = profile?.mobile || user?.user_metadata?.mobile || ''

    return { firstName, lastName, email, phone }
  }, [profile, user])

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setSuccess(false)

    if (!note.trim()) {
      setError('Please enter a message / note.')
      return
    }

    if (!user?.id) {
      setError('User not authenticated.')
      return
    }

    setIsSubmitting(true)
    try {
      // Campaign demo: keep the request in this session only
      if (isDemoMode()) {
        demoAddSupportRequest({
          firstName: fields.firstName,
          lastName: fields.lastName,
          email: fields.email,
          phone: fields.phone,
          note: note.trim(),
        })

        setNote('')
        setSuccess(true)
        setTimeout(() => {
          if (window.history.length > 1) navigate(-1)
          else navigate('/dashboard')
        }, 900)
        return
      }

      await api.createSupport({
        note: note.trim(),
        firstName: fields.firstName,
        lastName: fields.lastName,
        email: fields.email,
        phone: fields.phone,
        salonId: getSelectedSalonId() || undefined,
      })

      setNote('')
      setSuccess(true)

      // Behave like "go back" in the app; fall back to dashboard.
      setTimeout(() => {
        if (window.history.length > 1) navigate(-1)
        else navigate('/dashboard')
      }, 900)
    } catch (err) {
      console.error('Error submitting support request:', err)
      setError('An unexpected error occurred. Please try again.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const ReadOnlyField = ({ label, value }) => (
    <div>
      <label className="block text-sm font-bold text-gray-700 mb-2">{label}</label>
      <div className="w-full px-4 py-3 border border-gray-200 rounded-lg bg-gray-50 text-gray-600">
        {value || 'Not provided'}
      </div>
    </div>
  )

  return (
    <div className="min-h-screen bg-gray-50 pt-24 pb-12 px-4">
      <div className="max-w-3xl mx-auto">
        <div className="bg-white rounded-2xl shadow-lg border border-gray-100 overflow-hidden">
          <div className="px-6 sm:px-8 py-6 border-b border-gray-100 bg-gradient-to-br from-purple-50 via-pink-50 to-purple-50">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-gray-900">Support</h1>
                <p className="text-sm text-gray-600 mt-1">
                  Please fill out the form below and we&apos;ll get back to you as soon as possible.
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate(-1)}
                className="w-10 h-10 flex items-center justify-center rounded-full hover:bg-white/70 active:bg-white transition-all duration-200 text-gray-700"
                title="Back"
                aria-label="Back"
              >
                <i className="fas fa-arrow-left"></i>
              </button>
            </div>
          </div>

          <div className="px-6 sm:px-8 py-6">
            {error && (
              <div className="mb-5 p-3 bg-red-50 border border-red-200 rounded-lg">
                <div className="flex items-start">
                  <i className="fas fa-exclamation-circle text-red-600 mr-2 mt-0.5"></i>
                  <p className="text-red-700 text-sm font-medium">{error}</p>
                </div>
              </div>
            )}

            {success && (
              <div className="mb-5 p-3 bg-green-50 border border-green-200 rounded-lg">
                <div className="flex items-start">
                  <i className="fas fa-check-circle text-green-600 mr-2 mt-0.5"></i>
                  <p className="text-green-800 text-sm font-medium">
                    Your support request has been submitted successfully. We will get back to you soon.
                  </p>
                </div>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <ReadOnlyField label="First Name" value={fields.firstName} />
                <ReadOnlyField label="Last Name" value={fields.lastName} />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <ReadOnlyField label="Email" value={fields.email} />
                <ReadOnlyField label="Phone" value={fields.phone} />
              </div>

              <div>
                <label className="block text-sm font-bold text-gray-700 mb-2">
                  Message / Note <span className="text-red-500">*</span>
                </label>
                <textarea
                  value={note}
                  onChange={(e) => {
                    setNote(e.target.value)
                    if (error) setError('')
                  }}
                  disabled={isSubmitting}
                  rows={6}
                  placeholder="Please describe your issue or question..."
                  className={`w-full px-4 py-3 border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent disabled:opacity-50 disabled:cursor-not-allowed ${
                    error ? 'border-red-400' : 'border-gray-300'
                  }`}
                />
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full bg-secondary text-white py-3 rounded-lg hover:bg-gray-800 transition text-base sm:text-lg font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isSubmitting ? (
                  <span className="flex items-center justify-center">
                    <i className="fas fa-spinner fa-spin mr-2"></i>
                    Submitting...
                  </span>
                ) : (
                  'Submit'
                )}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  )
}

export default SupportPage


