import React, { useState, useEffect, useRef } from 'react'
import { api, getApiTokens } from '../services/apiClient'
import { useCurrency } from '../contexts/CurrencyContext'
import { formatPrice } from '../utils/currencyUtils'
import { sendNotification, NOTIFICATION_TYPES } from '../services/notificationService'
import { fetchBookingQuote, quoteToUiTotals } from '../utils/bookingQuote'
import { getSelectedSalonId } from '../utils/salonScope'
import { useBodyScrollLock } from '../hooks/useBodyScrollLock'
import { buildOutstandingFeeDisplayLines } from '../services/outstandingFeesService'
import { isDemoMode } from '../utils/demoMode'

// Dedupe rapid remounts (React Strict Mode) so we don't create multiple Stripe intents.
const intentInflight = new Map()

function getOrCreateIntent(key, loader) {
  const existing = intentInflight.get(key)
  if (existing) return existing
  const promise = Promise.resolve()
    .then(loader)
    .finally(() => {
      // Keep briefly so overlapping Strict Mode mounts share the same intent
      setTimeout(() => {
        if (intentInflight.get(key) === promise) intentInflight.delete(key)
      }, 1500)
    })
  intentInflight.set(key, promise)
  return promise
}

// Lazy load Stripe and React Stripe components only when PaymentModal is opened
let stripePromise = null
let stripeReactComponents = null

const loadStripeLazy = async () => {
  if (!stripePromise) {
    const publishableKey = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY
    if (!publishableKey || typeof publishableKey !== 'string') {
      throw new Error(
        'Stripe is not configured. Add VITE_STRIPE_PUBLISHABLE_KEY to your .env and restart the website.'
      )
    }

    // Load both @stripe/stripe-js and @stripe/react-stripe-js together
    const [stripeModule, reactStripeModule] = await Promise.all([
      import('@stripe/stripe-js'),
      import('@stripe/react-stripe-js'),
    ])

    stripePromise = stripeModule.loadStripe(publishableKey)
    stripeReactComponents = reactStripeModule
  }

  const stripe = await stripePromise
  if (!stripe) {
    throw new Error('Stripe failed to initialize. Check that VITE_STRIPE_PUBLISHABLE_KEY is valid.')
  }
  if (!stripeReactComponents) {
    throw new Error('Stripe React components failed to load.')
  }

  return { stripe, components: stripeReactComponents }
}

// PaymentForm component - receives Stripe components dynamically
// mode: 'booking' | 'reschedule_fee' | 'outstanding_fees'
const PaymentForm = ({
  amountInUSD,
  amountInPKR,
  onSuccess,
  onError,
  onCancel,
  appointmentData,
  bookingData,
  currency,
  StripeComponents,
  mode = 'booking',
  feeContext = null,
  onBusyChange,
}) => {
  const { useStripe, useElements, CardElement } = StripeComponents
  const stripe = useStripe()
  const elements = useElements()
  const [loading, setLoading] = useState(false)
  const [phase, setPhase] = useState('idle') // idle | paying | confirming
  const [clientSecret, setClientSecret] = useState(null)
  const [error, setError] = useState(null)
  const onSuccessRef = useRef(onSuccess)
  onSuccessRef.current = onSuccess

  const appointmentId =
    feeContext?.appointmentId || appointmentData?.id || appointmentData?.appointmentId || null
  const feeAmountKey = feeContext?.amountUSD
  const salonIdKey =
    appointmentData?.salonId ||
    appointmentData?.salon_id ||
    bookingData?.deal?.salon_id ||
    bookingData?.deal?.salonId ||
    bookingData?.salonId ||
    ''
  const serviceIdsKey = (appointmentData?.services || bookingData?.services || [])
    .map((s) => s?.id || s?.serviceId)
    .filter(Boolean)
    .join(',')
  const offerIdKey =
    appointmentData?.offerId ||
    appointmentData?.offer_id ||
    bookingData?.deal?.id ||
    ''
  const promoKey =
    appointmentData?.promoCode ||
    appointmentData?.discountCode ||
    bookingData?.promoCode ||
    bookingData?.discountCode ||
    ''

  useEffect(() => {
    let cancelled = false

    // Fetch payment intent from Edge Function
    const fetchPaymentIntent = async () => {
      // Don't fetch if amount is not valid
      if (!amountInUSD || amountInUSD <= 0 || isNaN(amountInUSD)) {
        console.log('⏳ Waiting for valid amount. Current amountInUSD:', amountInUSD)
        return
      }

      try {
        // Campaign demo: no real tokens / Stripe — simulate a successful payment
        if (isDemoMode()) {
          if (!cancelled) {
            const fakeIntent = {
              id: `demo_pi_${Date.now()}`,
              paymentIntentId: `demo_pi_${Date.now()}`,
              status: 'succeeded',
              _demo: true,
            }
            await onSuccessRef.current?.(fakeIntent)
          }
          return
        }

        const { access } = getApiTokens()
        
        if (!access) {
          if (!cancelled) setError('Please sign in to complete payment')
          return
        }

        const stripeCurrency = String(currency || 'USD').toLowerCase()
        const amountInCents = stripeCurrency === 'jpy'
          ? Math.round(amountInUSD)
          : Math.round(amountInUSD * 100)
        
        if (!amountInCents || amountInCents < 1) {
          throw new Error('Invalid payment amount.')
        }
        
        console.log('Fetching payment intent', { amount: amountInUSD, currency, amountInCents })

        const intentKey = [
          mode,
          appointmentId || '',
          stripeCurrency,
          String(amountInUSD),
          serviceIdsKey,
          offerIdKey,
          promoKey,
        ].join('|')
        
        const result = await getOrCreateIntent(intentKey, () => {
          if (mode === 'outstanding_fees') {
            return api.createOutstandingFeesIntent({
              currency: stripeCurrency,
              feeIds: Array.isArray(feeContext?.feeIds) ? feeContext.feeIds : undefined,
            })
          }
          if (mode === 'reschedule_fee') {
            return api.createRescheduleFee({
              appointmentId: appointmentId || undefined,
              currency: stripeCurrency,
            })
          }
          return api.createPaymentIntent({
            currency: stripeCurrency,
            appointmentId: appointmentId || undefined,
            salonId: salonIdKey || undefined,
            serviceIds: serviceIdsKey ? serviceIdsKey.split(',') : [],
            offerId: offerIdKey || undefined,
            promoCode: promoKey || undefined,
          })
        })

        if (cancelled) return

        if (result?.error) {
          throw new Error(result.error || 'Failed to create payment intent')
        }

        // Policy waived (fee amount 0 / outside window) — continue without charging.
        if (mode === 'reschedule_fee' && result?.waived) {
          try {
            if (appointmentId) {
              sessionStorage.setItem(`reschedule_fee_paid:${appointmentId}`, String(Date.now()))
            }
          } catch {
            // ignore
          }
          await onSuccessRef.current?.({
            id: result.paymentIntentId || `waived_${Date.now()}`,
            status: 'succeeded',
            amount: 0,
            waived: true,
            feeAlreadyPaid: false,
          })
          return
        }

        if (result?.waived) {
          throw new Error('No reschedule fee is due for this appointment.')
        }

        if (!result?.clientSecret) {
          throw new Error('Payment intent created but no client secret returned')
        }

        // Prefer server amount when present (display/log only — charge uses server intent)
        const chargedUsd = typeof result?.amountUsd === 'number' ? result.amountUsd : amountInUSD
        console.log('✅ Payment intent created successfully:', result.paymentIntentId || 'N/A', { chargedUsd })
        setClientSecret(result.clientSecret)
      } catch (err) {
        if (cancelled) return
        console.error('❌ Error fetching payment intent:', err)
        const errorMessage = err.message || 'Failed to initialize payment'
        
        // Check for network errors
        if (errorMessage.includes('Failed to fetch') || errorMessage.includes('network') || errorMessage.includes('NetworkError')) {
          setError('Network error: Unable to connect to payment service. Please check your internet connection and try again.')
        } else {
          setError(errorMessage)
        }
      }
    }

    setClientSecret(null)
    setError(null)
    fetchPaymentIntent()
    return () => {
      cancelled = true
    }
  }, [
    amountInUSD,
    currency,
    mode,
    appointmentId,
    feeAmountKey,
    salonIdKey,
    serviceIdsKey,
    offerIdKey,
    promoKey,
  ])

  const handleSubmit = async (e) => {
    e.preventDefault()

    if (!stripe || !elements || !clientSecret) {
      setError('Payment form is not ready. Please wait a moment and try again.')
      return
    }

    const cardElement = elements.getElement(CardElement)
    if (!cardElement) {
      setError('Card form is still loading. Please wait a moment and try again.')
      return
    }

    setLoading(true)
    setPhase('paying')
    setError(null)
    onBusyChange?.(true)

    try {
      console.log('💳 Confirming payment with Stripe...')
      
      const { error: stripeError, paymentIntent } = await stripe.confirmCardPayment(clientSecret, {
        payment_method: {
          card: cardElement,
        },
      })

      if (stripeError) {
        console.error('❌ Stripe payment error:', stripeError)
        let errorMessage = stripeError.message || 'Payment failed'
        
        // Provide user-friendly error messages
        if (stripeError.code === 'card_declined') {
          errorMessage = 'Your card was declined. Please try a different card or contact your bank.'
        } else if (stripeError.code === 'expired_card') {
          errorMessage = 'Your card has expired. Please use a different card.'
        } else if (stripeError.code === 'insufficient_funds') {
          errorMessage = 'Insufficient funds. Please try a different card.'
        } else if (stripeError.code === 'incomplete_zip' || stripeError.code === 'incomplete_postal_code') {
          errorMessage = 'Please enter a complete postal/zip code. For US addresses, use 5 digits (e.g., 12345) or 9 digits (e.g., 12345-6789).'
        } else if (stripeError.code === 'invalid_zip' || stripeError.code === 'invalid_postal_code') {
          errorMessage = 'The postal/zip code you entered is invalid. Please check and try again.'
        } else if (stripeError.code === 'incomplete_cvc' || stripeError.code === 'incomplete_cvv') {
          errorMessage = 'Please enter the complete 3-digit CVC/CVV code from the back of your card.'
        } else if (stripeError.code === 'incomplete_number') {
          errorMessage = 'Please enter the complete card number.'
        } else if (stripeError.code === 'incomplete_expiry') {
          errorMessage = 'Please enter the complete expiration date (MM/YY).'
        } else if (stripeError.type === 'validation_error') {
          // Handle other validation errors with a friendly message
          errorMessage = `Please check your card details: ${stripeError.message || 'Some information is missing or incorrect.'}`
        } else if (stripeError.type === 'card_error') {
          errorMessage = `Card error: ${stripeError.message}`
        } else if (stripeError.message?.includes('Failed to fetch') || stripeError.message?.includes('network')) {
          errorMessage = 'Network error: Unable to process payment. Please check your internet connection and try again.'
        }
        
        setError(errorMessage)
        setLoading(false)
        setPhase('idle')
        onBusyChange?.(false)
        return
      }

      if (!paymentIntent) {
        throw new Error('No payment intent returned from Stripe')
      }

      console.log('📊 Payment intent status:', paymentIntent.status, 'ID:', paymentIntent.id)

      if (paymentIntent.status === 'succeeded') {
        console.log('✅ Payment succeeded:', paymentIntent.id)
        setError(null)
        setPhase('confirming')
        await onSuccess(paymentIntent)
      } else {
        console.warn('⚠️ Payment intent status is not succeeded:', paymentIntent.status)
        setError(`Payment status: ${paymentIntent.status}. Please try again or contact support.`)
        setLoading(false)
        setPhase('idle')
        onBusyChange?.(false)
      }
    } catch (err) {
      console.error('❌ Payment error:', err)
      let errorMessage = err.message || 'Payment failed. Please try again.'
      
      // Check for network errors
      if (errorMessage.includes('Failed to fetch') || errorMessage.includes('network') || errorMessage.includes('NetworkError')) {
        errorMessage = 'Network error: Unable to process payment. Please check your internet connection and try again.'
      } else if (errorMessage.includes('Stripe')) {
        errorMessage = 'Payment service error. Please try again or contact support.'
      }
      
      setError(errorMessage)
      setLoading(false)
      setPhase('idle')
      onBusyChange?.(false)
    }
  }

  const cardElementOptions = {
    style: {
      base: {
        fontSize: '16px',
        color: '#424770',
        '::placeholder': {
          color: '#aab7c4',
        },
      },
      invalid: {
        color: '#9e2146',
      },
    },
  }

  const isBusy = phase === 'paying' || phase === 'confirming'

  return (
    <div className="relative">
      {isBusy && (
        <div className="absolute inset-0 z-10 bg-white flex flex-col items-center justify-center py-8 px-2 text-center" role="status" aria-live="polite">
          <div className="w-14 h-14 mx-auto mb-4 rounded-full border-4 border-purple-100 border-t-purple-600 animate-spin brand-loader" />
          <h3 className="text-xl font-bold text-gray-900 mb-2">
            {phase === 'confirming' ? 'Confirming your booking' : 'Processing payment'}
          </h3>
          <p className="text-sm text-gray-600 max-w-sm mx-auto">
            {phase === 'confirming'
              ? 'Payment received. Please keep this window open while we confirm your appointment.'
              : 'Securely charging your card. This usually takes a few seconds.'}
          </p>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="bg-gray-50 p-4 rounded-lg border border-gray-200">
          <label className="block text-sm font-medium text-gray-700 mb-2">
            Card Details
          </label>
          <div className="p-3 bg-white rounded border border-gray-300">
            <CardElement options={cardElementOptions} />
          </div>
        </div>

        {error && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg">
            <p className="text-red-600 text-sm">{error}</p>
          </div>
        )}

        <div className="bg-blue-50 p-4 rounded-lg border border-blue-200">
          <p className="text-sm text-blue-800 mb-2">
            <strong>Test Card:</strong> 4242 4242 4242 4242
          </p>
          <p className="text-xs text-blue-600">
            Use any future expiry date and any 3-digit CVC
          </p>
        </div>

        <div className="flex gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="flex-1 bg-gray-200 text-gray-700 px-6 py-3 rounded-lg hover:bg-gray-300 transition disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!stripe || !clientSecret || loading}
            className="flex-1 brand-btn px-6 py-3 rounded-lg shadow-sm transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            Pay {formatPrice(amountInUSD, currency)}
          </button>
        </div>
      </form>
    </div>
  )
}

const PaymentModal = ({
  show,
  onClose,
  onSuccess,
  bookingData,
  appointmentData,
  mode = 'booking',
  feeContext = null,
}) => {
  const { currency } = useCurrency()
  const [amountInUSD, setAmountInUSD] = useState(0)
  const [amountInPKR, setAmountInPKR] = useState(0)
  const [stripePromiseState, setStripePromiseState] = useState(null)
  const [stripeComponents, setStripeComponents] = useState(null)
  const [stripeLoadError, setStripeLoadError] = useState(null)
  const [busy, setBusy] = useState(false)

  // Try Demo: never load Stripe — immediately complete a simulated payment
  useEffect(() => {
    if (!show || !isDemoMode()) return
    let cancelled = false
    setBusy(true)
    setStripeLoadError(null)
    ;(async () => {
      try {
        await onSuccess?.({
          paymentIntentId: `demo_pi_${Date.now()}`,
          paymentStatus: 'paid',
          paymentMethod: 'card',
          amountUSD: amountInUSD,
          amountPKR: amountInPKR,
          waived: false,
          feeAlreadyPaid: false,
          _demo: true,
        })
      } catch (err) {
        console.error('Demo payment simulation failed:', err)
      } finally {
        if (!cancelled) setBusy(false)
      }
    })()
    return () => {
      cancelled = true
    }
    // intentionally omit amount* — demo only needs to fire once when modal opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show])

  // Lazy load Stripe when modal opens (skipped in Try Demo)
  useEffect(() => {
    if (!show) {
      setBusy(false)
      setStripeLoadError(null)
      return
    }

    if (isDemoMode()) return

    let cancelled = false
    setStripeLoadError(null)

    loadStripeLazy()
      .then(({ stripe, components }) => {
        if (cancelled) return
        setStripePromiseState(stripe)
        setStripeComponents(components)
      })
      .catch((err) => {
        console.error('❌ Failed to load Stripe payment form:', err)
        if (cancelled) return
        setStripeLoadError(err?.message || 'Failed to load payment form')
      })

    return () => {
      cancelled = true
    }
  }, [show])

  useEffect(() => {
    const calculateAmounts = async () => {
      // Reschedule fee / outstanding dues: amount comes from feeContext (server summary)
      if (
        show &&
        (mode === 'reschedule_fee' || mode === 'outstanding_fees') &&
        feeContext &&
        typeof feeContext.amountUSD === 'number'
      ) {
        const feeAmount = Math.max(feeContext.amountUSD, 0)
        setAmountInUSD(feeAmount)
        setAmountInPKR(feeAmount)
        return
      }

      if (!show || mode !== 'booking') return

      // Card booking charges the full booking total (not PAY_NOW_PERCENT deposit).
      // payNowAmount is informational only — using it here showed ~30% of the review total.
      const applyFullTotal = (total) => {
        const amount = Math.max(Number(total) || 0, 0)
        setAmountInUSD(amount)
        setAmountInPKR(amount)
      }

      const pendingTotal = Number(appointmentData?.totalAmount)
      if (Number.isFinite(pendingTotal) && pendingTotal > 0) {
        applyFullTotal(pendingTotal)
        return
      }

      if (bookingData?._serverQuote) {
        const quoteUi = quoteToUiTotals(bookingData._serverQuote)
        applyFullTotal(quoteUi.total)
        return
      }

      if (bookingData?.services?.length > 0) {
        try {
          const quote = await fetchBookingQuote({
            salonId:
              bookingData.deal?.salon_id ||
              bookingData.deal?.salonId ||
              bookingData.salonId ||
              appointmentData?.salonId ||
              getSelectedSalonId(),
            serviceIds: bookingData.services.map((s) => s.id || s.serviceId).filter(Boolean),
            offerId: bookingData.deal?.isDurationSplit ? null : bookingData.deal?.id,
            promoCode: bookingData.promoCode || bookingData.discountCode || null,
          })
          const quoteUi = quoteToUiTotals(quote)
          applyFullTotal(quoteUi.total)
        } catch (error) {
          console.error('Error loading server quote in PaymentModal:', error)
          setAmountInUSD(0)
          setAmountInPKR(0)
        }
      } else {
        console.warn('⚠️ PaymentModal opened but booking/appointment data is invalid:', {
          hasBookingData: !!bookingData,
          servicesCount: bookingData?.services?.length || 0,
          hasAppointmentData: !!appointmentData,
        })
      }
    }

    calculateAmounts()
  }, [show, bookingData, appointmentData, mode, feeContext])

  useBodyScrollLock(show)

  if (!show) return null

  const handlePaymentSuccess = async (paymentIntent) => {
    await onSuccess({
      paymentIntentId: paymentIntent.id,
      paymentStatus: 'paid',
      paymentMethod: 'card',
      amountUSD: amountInUSD,
      amountPKR: amountInPKR,
      waived: Boolean(paymentIntent?.waived),
      feeAlreadyPaid: Boolean(paymentIntent?.feeAlreadyPaid || paymentIntent?.waived),
    })
  }

  const handleRequestClose = () => {
    if (busy) return
    onClose()
  }

  return (
    <div
      className="fixed inset-0 bg-black/50 flex items-center justify-center z-[10060] p-4 overscroll-none"
    >
      <div className="bg-white rounded-xl max-w-md w-full p-6 sm:p-8 max-h-[90vh] overflow-y-auto overscroll-contain" onClick={(e) => e.stopPropagation()}>
        <div className="flex justify-between items-start mb-6">
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold text-gray-900">
              {busy
                ? 'Please wait'
                : mode === 'outstanding_fees'
                  ? 'Pay outstanding dues'
                  : 'Complete Payment'}
            </h2>
            <p className="text-sm text-gray-600 mt-1">
              {busy
                ? "Don't close this window"
                : isDemoMode()
                  ? 'Demo mode — payment is simulated locally'
                : mode === 'outstanding_fees'
                  ? 'Cancel and reschedule policy fees only — not unpaid service totals on your bookings'
                  : 'Secure payment powered by Stripe'}
            </p>
          </div>
          {!busy && (
            <button type="button" onClick={handleRequestClose} className="text-gray-500 hover:text-gray-700" aria-label="Close payment">
              <i className="fas fa-times text-xl"></i>
            </button>
          )}
        </div>

        {!busy && (
        <div className="mb-6">
          <div className="bg-gray-50 p-4 rounded-lg">
            {mode === 'outstanding_fees' ? (
              <>
                <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-3">
                  You&apos;re paying
                </p>
                {(() => {
                  const lines = buildOutstandingFeeDisplayLines(feeContext?.fees || [])
                  if (lines.length === 0) {
                    return (
                      <p className="text-sm text-gray-600 mb-3">
                        Outstanding cancel and reschedule fees for your appointments.
                      </p>
                    )
                  }
                  return (
                    <ul className="space-y-2.5 mb-3">
                      {lines.map((line) => (
                        <li key={line.key} className="flex justify-between items-start gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-gray-800">{line.label}</p>
                            {line.bookingReferenceId ? (
                              <p className="text-xs text-gray-500 break-all">
                                Booking {line.bookingReferenceId}
                              </p>
                            ) : null}
                          </div>
                          <span className="text-sm font-semibold text-gray-900 shrink-0">
                            {formatPrice(line.amountUsd, currency)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )
                })()}
                <div className="flex justify-between items-center pt-3 border-t border-gray-200">
                  <span className="text-gray-700 font-medium">Total to charge</span>
                  <span className="text-2xl font-bold text-gray-900">
                    {formatPrice(amountInUSD, currency)}
                  </span>
                </div>
                <p className="mt-2 text-[11px] text-gray-500">
                  Unpaid (Cash) service amounts on My Bookings are separate and paid at the salon.
                </p>
              </>
            ) : (
              <div className="flex justify-between items-center mb-2">
                <span className="text-gray-600">Amount ({currency}):</span>
                <span className="text-2xl font-bold text-gray-900">
                  {formatPrice(amountInUSD, currency)}
                </span>
              </div>
            )}
          </div>
        </div>
        )}

        {isDemoMode() ? (
          <div className="py-6 text-center">
            <i className="fas fa-spinner fa-spin text-2xl text-primary mb-3" aria-hidden="true" />
            <p className="text-sm text-gray-600">Confirming demo payment…</p>
          </div>
        ) : stripePromiseState && stripeComponents ? (
          (() => {
            const { Elements } = stripeComponents
            return (
              <Elements stripe={stripePromiseState}>
                <PaymentForm
                  amountInUSD={amountInUSD}
                  amountInPKR={amountInPKR}
                  onSuccess={handlePaymentSuccess}
                  onError={(error) => {
                    console.error('Payment error:', error)
                  }}
                  onCancel={handleRequestClose}
                  appointmentData={appointmentData}
                  bookingData={bookingData}
                  currency={currency}
                  StripeComponents={stripeComponents}
                  mode={mode}
                  feeContext={feeContext}
                  onBusyChange={setBusy}
                />
              </Elements>
            )
          })()
        ) : stripeLoadError ? (
          <div className="py-6">
            <div className="p-4 bg-red-50 border border-red-200 rounded-lg mb-4">
              <p className="text-red-700 text-sm">{stripeLoadError}</p>
            </div>
            <button
              type="button"
              onClick={handleRequestClose}
              className="w-full bg-gray-200 text-gray-700 px-6 py-3 rounded-lg hover:bg-gray-300 transition"
            >
              Close
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-center py-8">
            <div className="text-center">
              <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-primary mb-4"></div>
              <p className="text-gray-600">Loading payment form...</p>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default PaymentModal
