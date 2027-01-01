import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  checkoutCart,
  getCart,
  removeCartItem,
  subscribeCartChanged,
  validateCart,
} from '../../services/cartService'
import {
  editorForServiceError,
  enrichCartItems,
  formatCartServiceLine,
  friendlyCartErrorMessage,
  getCartItemDayCount,
  getCartItemPreview,
  getCartItemServices,
  getCartItemTitle,
  getOfferCampaignErrors,
  isCartItemCheckoutable,
  matchErrorsToServices,
  normalizeCartCheckoutResult,
  formatCartCheckoutEmptyMessage,
} from '../../utils/cartDisplay'
import { buildCartItemPaymentPending } from '../../utils/cartItemHydrate'
import {
  createPaymentHoldFromPending,
  confirmPaymentHold,
  releasePaymentHold,
  releaseStalePaymentHoldsForUser,
} from '../../utils/paymentHoldUtils'
import { getSelectedSalonId } from '../../utils/salonScope'
import { formatPrice } from '../../utils/currencyUtils'
import { api } from '../../services/apiClient'
import { getProfessionals } from '../../services/professionalService'
import { useAuth } from '../../hooks/useAuth'
import PaymentModal from '../PaymentModal'
import { isDemoMode } from '../../utils/demoMode'
import { useSolutionConfig } from '../../contexts/SolutionConfigContext'

/**
 * Backend cart drawer:
 * - Collapsible package rows with real service + professional names
 * - Book available → review + cash/card → checkout
 */
export default function PersistentCartModal({
  show,
  onClose,
  salonId: salonIdProp,
  currency = 'USD',
  catalogServices = [],
  catalogProfessionals = [],
  onEditItem,
  onBooked,
}) {
  const salonId = salonIdProp || getSelectedSalonId()
  const { user, profile } = useAuth()
  const { isAvailable } = useSolutionConfig()
  const cardPaymentsAvailable = isAvailable('salon.payments.online')
  const [loading, setLoading] = useState(false)
  /** Which footer/action is in flight — avoids flipping Book to "Please wait…" during validate. */
  const [busyAction, setBusyAction] = useState(null) // validate | review | checkout | remove
  const busy = Boolean(busyAction)
  const [cart, setCart] = useState({ items: [] })
  const [localServices, setLocalServices] = useState([])
  const [localPros, setLocalPros] = useState([])
  const [localOffers, setLocalOffers] = useState([])
  const [validation, setValidation] = useState(null)
  const [error, setError] = useState('')
  const [successMsg, setSuccessMsg] = useState('')
  const [checkoutDebugJson, setCheckoutDebugJson] = useState('')
  const [phase, setPhase] = useState('cart') // cart | review
  const [paymentMethod, setPaymentMethod] = useState('cash')
  const [selectedIds, setSelectedIds] = useState([])
  const [expandedIds, setExpandedIds] = useState({})
  const [showCartPaymentModal, setShowCartPaymentModal] = useState(false)
  const [pendingCartPayment, setPendingCartPayment] = useState(null)
  const [cartPaymentBookingData, setCartPaymentBookingData] = useState(null)
  const paymentWaiterRef = useRef(null)

  const resolvedServices = useMemo(() => {
    if (Array.isArray(catalogServices) && catalogServices.length) return catalogServices
    return localServices
  }, [catalogServices, localServices])

  const resolvedPros = useMemo(() => {
    if (Array.isArray(catalogProfessionals) && catalogProfessionals.length) {
      return catalogProfessionals
    }
    return localPros
  }, [catalogProfessionals, localPros])

  /** cartItemToBookingState expects category → services nesting. */
  const hydrateCategories = useMemo(
    () => [{ id: '_cart', name: 'Services', services: resolvedServices }],
    [resolvedServices],
  )

  const items = useMemo(() => {
    const raw = Array.isArray(cart?.items) ? cart.items : []
    return enrichCartItems(raw, {
      services: resolvedServices,
      professionals: resolvedPros,
      offers: localOffers,
    })
  }, [cart, resolvedServices, resolvedPros, localOffers])

  const itemIds = useMemo(
    () => items.map((i) => String(i.id || i.cartItemId)).filter(Boolean),
    [items],
  )

  // Keep selection in sync with cart: prune gone ids; select newly added lines.
  useEffect(() => {
    setSelectedIds((prev) => {
      const prevSet = new Set((prev || []).map(String))
      if (!itemIds.length) return []
      if (!prevSet.size) return itemIds
      const kept = itemIds.filter((id) => prevSet.has(id))
      const added = itemIds.filter((id) => !prevSet.has(id))
      return [...kept, ...added]
    })
  }, [itemIds])

  const allSelected = itemIds.length > 0 && itemIds.every((id) => selectedIds.map(String).includes(id))
  const uncheckedIds = itemIds.filter((id) => !selectedIds.map(String).includes(id))

  const toggleItemSelected = (id) => {
    const key = String(id)
    setSelectedIds((prev) => {
      const set = new Set((prev || []).map(String))
      if (set.has(key)) set.delete(key)
      else set.add(key)
      return Array.from(set)
    })
  }

  const handleSelectAll = () => {
    setSelectedIds(allSelected ? [] : itemIds)
  }

  const loadCatalog = useCallback(async () => {
    if (!salonId) return
    try {
      const needsSvc = !(Array.isArray(catalogServices) && catalogServices.length)
      const needsPro = !(Array.isArray(catalogProfessionals) && catalogProfessionals.length)
      const [svcRes, proRes, offerRes] = await Promise.all([
        needsSvc ? api.services(salonId).catch(() => []) : Promise.resolve(catalogServices),
        needsPro ? getProfessionals().catch(() => ({ data: [] })) : Promise.resolve({ data: catalogProfessionals }),
        api.offers(salonId).catch(() => []),
      ])
      if (needsSvc) {
        const svcList = Array.isArray(svcRes) ? svcRes : svcRes?.items || []
        setLocalServices(svcList)
      }
      if (needsPro) {
        const proList = Array.isArray(proRes?.data)
          ? proRes.data
          : Array.isArray(proRes)
            ? proRes
            : []
        setLocalPros(proList)
      }
      const offers = Array.isArray(offerRes) ? offerRes : offerRes?.items || []
      setLocalOffers(offers)
    } catch {
      // Names may still come from payload fields
    }
  }, [salonId, catalogServices, catalogProfessionals])

  const load = useCallback(async () => {
    if (!salonId) return { items: [] }
    setLoading(true)
    setError('')
    try {
      const data = await getCart(salonId)
      const next = data || { items: [] }
      setCart(next)
      return next
    } catch (err) {
      setError(err?.message || 'Could not load cart')
      return { items: [] }
    } finally {
      setLoading(false)
    }
  }, [salonId])

  useEffect(() => {
    if (!show) {
      setBusyAction(null)
      return
    }
    setPhase('cart')
    setSuccessMsg('')
    setBusyAction(null)
    loadCatalog()
    load()
    return subscribeCartChanged(() => {
      load()
    })
  }, [show, load, loadCatalog])

  const errorsByItem = useMemo(() => {
    const map = new Map()
    ;(validation?.items || []).forEach((row) => {
      if (row?.cartItemId) map.set(String(row.cartItemId), row)
    })
    return map
  }, [validation])

  const validIds = useMemo(() => {
    if (!validation?.items) return items.map((i) => i.id).filter(Boolean)
    return (validation.items || [])
      .filter((row) => isCartItemCheckoutable(row))
      .map((row) => row.cartItemId)
      .filter(Boolean)
  }, [validation, items])

  const reviewItems = useMemo(() => {
    const idSet = new Set((selectedIds.length ? selectedIds : validIds).map(String))
    return items.filter((i) => idSet.has(String(i.id || i.cartItemId)))
  }, [items, selectedIds, validIds])

  const reviewTotal = useMemo(() => {
    return reviewItems.reduce((sum, item) => {
      const row = errorsByItem.get(String(item.id || item.cartItemId))
      const total =
        row?.pricing?.total ??
        item.pricingSnapshot?.total ??
        item.pricing_snapshot?.total ??
        0
      return sum + (Number(total) || 0)
    }, 0)
  }, [reviewItems, errorsByItem])

  const toggleExpanded = (id) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  const openAppointmentsLatest = useCallback(() => {
    try {
      sessionStorage.setItem(
        'bookings_open_prefs',
        JSON.stringify({ filter: 'upcoming', sortBy: 'latest' }),
      )
    } catch {
      /* ignore */
    }
    try {
      onClose?.()
    } catch {
      /* ignore */
    }
    window.dispatchEvent(new CustomEvent('refreshAppointments'))
    window.dispatchEvent(
      new CustomEvent('openBookingsSidebar', {
        detail: { filter: 'upcoming', sortBy: 'latest' },
      }),
    )
  }, [onClose])

  const handleValidate = async () => {
    if (!items.length || busy) return
    if (!selectedIds.length) {
      setError('Select at least one item to check availability.')
      return
    }
    setBusyAction('validate')
    setError('')
    setSuccessMsg('')
    try {
      const result = await validateCart({
        salonId,
        itemIds: selectedIds,
        paymentMethod,
      })
      setValidation(result)
      const next = {}
      ;(result?.items || []).forEach((row) => {
        if (row?.ok === false && row.cartItemId) next[String(row.cartItemId)] = true
      })
      setExpandedIds((prev) => ({ ...prev, ...next }))
      if (result?.ok) setSuccessMsg('Selected items are available.')
      else setSuccessMsg('')
    } catch (err) {
      setError(err?.message || 'Validation failed')
    } finally {
      setBusyAction(null)
    }
  }

  const goToReview = async () => {
    if (!items.length || busy) return
    if (!selectedIds.length) {
      setError('Select at least one item to book.')
      return
    }
    setBusyAction('review')
    setError('')
    setSuccessMsg('')
    try {
      const result = await validateCart({
        salonId,
        itemIds: selectedIds,
        paymentMethod,
      })
      setValidation(result)
      const okIds = (result?.items || [])
        .filter((row) => isCartItemCheckoutable(row))
        .map((row) => row.cartItemId)
        .filter(Boolean)
      if (!okIds.length) {
        const next = {}
        ;(result?.items || []).forEach((row) => {
          if (row?.ok === false && row.cartItemId) next[String(row.cartItemId)] = true
        })
        setExpandedIds((prev) => ({ ...prev, ...next }))
        setError('No available selected items to book. Fix unavailable services below, then try again.')
        setPhase('cart')
        return
      }
      setSelectedIds(okIds.map(String))
      setPhase('review')
    } catch (err) {
      setError(err?.message || 'Could not prepare checkout')
    } finally {
      setBusyAction(null)
    }
  }

  const finishCartStripeWait = useCallback((result) => {
    const resolve = paymentWaiterRef.current
    paymentWaiterRef.current = null
    setShowCartPaymentModal(false)
    setPendingCartPayment(null)
    setCartPaymentBookingData(null)
    if (typeof resolve === 'function') resolve(result)
  }, [])

  const waitForCartStripePayment = useCallback((pending, bookingPatch) => {
    // Demo never opens Stripe — treat as a simulated paid intent
    if (isDemoMode()) {
      return Promise.resolve({
        ok: true,
        paymentResult: {
          id: `demo_pi_${Date.now()}`,
          paymentIntentId: `demo_pi_${Date.now()}`,
          status: 'succeeded',
          _demo: true,
        },
      })
    }
    return new Promise((resolve) => {
      paymentWaiterRef.current = resolve
      setPendingCartPayment(pending)
      setCartPaymentBookingData(bookingPatch || null)
      setShowCartPaymentModal(true)
    })
  }, [])

  const handleCartPaymentSuccess = useCallback(
    async (paymentResult) => {
      finishCartStripeWait({ ok: true, paymentResult })
    },
    [finishCartStripeWait],
  )

  const handleCartPaymentClose = useCallback(() => {
    const hold = pendingCartPayment?.paymentHold
    finishCartStripeWait({ ok: false, cancelled: true })
    if (hold) {
      releasePaymentHold(hold)
    }
  }, [finishCartStripeWait, pendingCartPayment])

  const handleConfirmCardCheckout = async (stillValid, checked) => {
    // Try Demo: skip Stripe entirely — book locally as paid card
    if (isDemoMode()) {
      await handleConfirmCashCheckout(stillValid, { forceCardPaid: true })
      return
    }

    if (!user?.id) {
      setError('Sign in to pay by card.')
      return
    }

    const idSet = new Set(stillValid.map(String))
    const queue = items.filter((item) => idSet.has(String(item?.id || item?.cartItemId)))
    const pricingById = new Map()
    ;(checked?.items || []).forEach((row) => {
      if (row?.cartItemId) pricingById.set(String(row.cartItemId), row.pricing || null)
    })

    let bookedCount = 0
    const bookedIds = []
    const failed = []
    let stoppedEarly = false

    // Clear orphan holds before creating new ones (same slots as this package).
    await releaseStalePaymentHoldsForUser(user.id)

    for (const item of queue) {
      const cartItemId = item?.id || item?.cartItemId
      let activeHold = null
      try {
        const built = await buildCartItemPaymentPending(item, {
          userId: user.id,
          profileId: profile?.id || null,
          salonId,
          specialists: resolvedPros,
          categories: hydrateCategories,
          pricingHint: pricingById.get(String(cartItemId)),
        })
        if (!built.success || !built.pending) {
          failed.push({ cartItemId, message: built.error || 'Could not prepare card payment.' })
          continue
        }

        const holdResult = await createPaymentHoldFromPending(built.pending)
        if (!holdResult.success) {
          failed.push({
            cartItemId,
            message: holdResult.error || 'Could not reserve this time slot.',
          })
          continue
        }
        activeHold = holdResult.hold

        const pendingWithHold = {
          ...built.pending,
          paymentHold: holdResult.hold,
          // Tie Stripe intent to the reserved hold (same as confirming by primaryId).
          id: holdResult.hold.primaryId || holdResult.hold.holdIds?.[0] || null,
          appointmentId: holdResult.hold.primaryId || holdResult.hold.holdIds?.[0] || null,
        }
        const pay = await waitForCartStripePayment(pendingWithHold, built.bookingPatch)
        if (!pay?.ok) {
          // Modal onClose already releases the hold.
          activeHold = null
          stoppedEarly = true
          failed.push({ cartItemId, message: 'Payment cancelled.', cancelled: true })
          break
        }

        const confirmResult = await confirmPaymentHold(
          holdResult.hold,
          pay.paymentResult?.paymentIntentId || null,
          built.pending.notes || null,
        )
        if (!confirmResult.success) {
          const holdId = holdResult.hold?.primaryId || holdResult.hold?.holdIds?.[0] || null
          let refunded = false
          if (holdId) {
            try {
              const { processRefund } = await import('../../services/refundService')
              const refundResult = await processRefund(holdId, 'requested_by_customer')
              refunded = !!refundResult?.success
            } catch (refundErr) {
              console.warn('[cart card] refund after confirm failure:', refundErr)
            }
          }
          if (!refunded) {
            await releasePaymentHold(holdResult.hold)
          }
          activeHold = null
          failed.push({
            cartItemId,
            message: confirmResult.error || 'Payment succeeded but booking could not be confirmed.',
          })
          continue
        }
        activeHold = null

        try {
          await removeCartItem(cartItemId, salonId)
        } catch (removeErr) {
          console.warn('[cart card] booked but cart line remove failed:', removeErr)
        }

        bookedCount += 1
        bookedIds.push(cartItemId)
        setCart((prev) => ({
          ...(prev || {}),
          items: (Array.isArray(prev?.items) ? prev.items : []).filter(
            (row) => String(row?.id || row?.cartItemId) !== String(cartItemId),
          ),
        }))
        setSelectedIds((prev) => prev.filter((id) => String(id) !== String(cartItemId)))
      } catch (err) {
        if (activeHold) {
          await releasePaymentHold(activeHold)
        }
        failed.push({
          cartItemId,
          message: err?.message || 'Card checkout failed for this item.',
        })
      }
    }

    const failedCount = failed.filter((row) => !row.cancelled).length
    const bookedSet = new Set(bookedIds.map(String))

    if (bookedCount > 0) {
      setSuccessMsg(
        `Booked ${bookedCount} item(s)${failedCount ? `, ${failedCount} still need attention` : ''}.`,
      )
      setError('')
      setCheckoutDebugJson('')
      setValidation(null)
    } else {
      setSuccessMsg('')
      const cancelOnly = stoppedEarly && failed.every((row) => row.cancelled)
      const firstFail = failed.find((row) => !row.cancelled) || failed[0]
      setError(
        cancelOnly
          ? 'Payment cancelled. No bookings were created.'
          : firstFail?.message || 'Card checkout did not complete.',
      )
      setCheckoutDebugJson('')
      if (failedCount) {
        setValidation({
          ok: false,
          items: failed
            .filter((row) => !row.cancelled)
            .map((row) => ({
              cartItemId: row.cartItemId,
              ok: false,
              errors: [{ message: row.message }],
            })),
        })
        const next = {}
        failed.forEach((row) => {
          if (row.cartItemId && !row.cancelled) next[String(row.cartItemId)] = true
        })
        setExpandedIds((prev) => ({ ...prev, ...next }))
      }
    }

    const refreshed = await load()
    const remainingAfter = Array.isArray(refreshed?.items) ? refreshed.items : []
    setPhase('cart')
    if (typeof onBooked === 'function' && bookedCount) {
      onBooked({ bookedCount, bookedIds, failed })
    }
    maybeOpenAppointmentsAfterBooking(bookedCount, remainingAfter)
  }

  const handleConfirmCashCheckout = async (stillValid, options = {}) => {
    // Abandoned card holds can block cash checkout on the same slots.
    if (user?.id) {
      await releaseStalePaymentHoldsForUser(user.id)
    }
    const method = options.forceCardPaid ? 'card' : 'cash'
    const result = await checkoutCart({
      salonId,
      itemIds: stillValid,
      paymentMethod: method,
      paymentIntentId: null,
      includeEnvelope: true,
    })
    const normalized = normalizeCartCheckoutResult(result)
    const { bookedCount, failedCount, bookedIds, failedIds, failed } = normalized
    const bookedSet = new Set(bookedIds.map(String))
    if (bookedSet.size) {
      setCart((prev) => ({
        ...(prev || {}),
        items: (Array.isArray(prev?.items) ? prev.items : []).filter(
          (item) => !bookedSet.has(String(item?.id || item?.cartItemId)),
        ),
      }))
      setSelectedIds((prev) => prev.filter((id) => !bookedSet.has(String(id))))
    }

    const checkoutItems = items.filter((item) =>
      stillValid.map(String).includes(String(item?.id || item?.cartItemId)),
    )
    const isMultiDay = checkoutItems.some((item) => getCartItemDayCount(item) > 1)

    if (bookedCount > 0) {
      setSuccessMsg(
        `Booked ${bookedCount} item(s)${failedCount ? `, ${failedCount} still need attention` : ''}.`,
      )
      setError('')
      setCheckoutDebugJson('')
    } else {
      setSuccessMsg('')
      setError(formatCartCheckoutEmptyMessage(normalized, { isMultiDay }))
      if (!failed.length) {
        const debugPayload = normalized.envelope || { success: true, data: normalized.rawData }
        const debugText = JSON.stringify(debugPayload, null, 2)
        setCheckoutDebugJson(debugText)
        try {
          // eslint-disable-next-line no-console
          console.warn('[cart/checkout] zero bookings, empty failed — raw envelope:\n', debugText)
        } catch {
          /* no-op */
        }
      } else {
        setCheckoutDebugJson('')
        setValidation({
          ok: false,
          items: failed.map((row) => ({
            cartItemId: row?.cartItemId || row?.cart_item_id || row?.id,
            ok: false,
            errors: Array.isArray(row?.errors)
              ? row.errors
              : row?.message
                ? [{ message: row.message, code: row.code }]
                : [],
          })),
        })
        const next = {}
        failedIds.forEach((id) => {
          next[String(id)] = true
        })
        setExpandedIds((prev) => ({ ...prev, ...next }))
      }
    }

    const refreshed = await load()
    const remainingAfter = Array.isArray(refreshed?.items) ? refreshed.items : []
    if (bookedCount > 0) setValidation(null)
    setPhase('cart')
    if (typeof onBooked === 'function' && bookedCount) onBooked(result)
    maybeOpenAppointmentsAfterBooking(bookedCount, remainingAfter)
  }

  const handleConfirmCheckout = async () => {
    const ids = selectedIds.length ? selectedIds : []
    if (!ids.length) {
      setError('Select at least one item to book.')
      return
    }
    if (busy) return
    setBusyAction('checkout')
    setError('')
    setSuccessMsg('')
    try {
      const checked = await validateCart({
        salonId,
        itemIds: ids,
        paymentMethod,
      })
      setValidation(checked)
      const stillValid = (checked?.items || [])
        .filter((r) => isCartItemCheckoutable(r))
        .map((r) => r.cartItemId)
      if (!stillValid.length) {
        setError('No available items to book. Fix or remove unavailable packages first.')
        setPhase('cart')
        return
      }

      // Demo: always local checkout (card = paid locally, no Stripe modal)
      if (isDemoMode()) {
        await handleConfirmCashCheckout(stillValid, {
          forceCardPaid: paymentMethod === 'card',
        })
        return
      }

      if (paymentMethod === 'card') {
        await handleConfirmCardCheckout(stillValid, checked)
        return
      }

      await handleConfirmCashCheckout(stillValid)
    } catch (err) {
      setError(err?.message || 'Checkout failed')
    } finally {
      setBusyAction(null)
    }
  }

  const handleRemove = async (itemId) => {
    if (busy) return
    const key = String(itemId)
    if (selectedIds.map(String).includes(key)) {
      setError('Uncheck the item before removing it.')
      return
    }
    setBusyAction('remove')
    try {
      await removeCartItem(itemId, salonId)
      await load()
      setValidation(null)
    } catch (err) {
      setError(err?.message || 'Could not remove item')
    } finally {
      setBusyAction(null)
    }
  }

  const handleRemoveUnchecked = async () => {
    if (busy) return
    const toRemove = uncheckedIds
    if (!toRemove.length) {
      setError(
        selectedIds.length
          ? 'Uncheck items you want to remove, or use Remove on each unchecked line.'
          : 'No items to remove.',
      )
      return
    }
    setBusyAction('remove')
    setError('')
    try {
      for (const id of toRemove) {
        await removeCartItem(id, salonId)
      }
      await load()
      setValidation(null)
    } catch (err) {
      setError(err?.message || 'Could not remove items')
      await load()
    } finally {
      setBusyAction(null)
    }
  }

  const maybeOpenAppointmentsAfterBooking = (bookedCount, remainingItems) => {
    if (!bookedCount) return
    const remaining = Array.isArray(remainingItems) ? remainingItems.length : itemIds.length
    if (remaining === 0) {
      openAppointmentsLatest()
    }
  }

  const triggerEdit = (item, editor, service = null, error = null) => {
    onEditItem?.({
      item,
      editor,
      service,
      error,
      serviceId: service?.serviceId || service?.service_id || null,
    })
  }

  if (!show && !showCartPaymentModal) return null

  return (
    <>
    {show ? (
    <div className="fixed inset-0 z-[10040] flex justify-end bg-black/40" role="dialog" aria-modal="true">
      <button
        type="button"
        className="flex-1 cursor-default"
        aria-label="Close cart"
        onClick={() => {
          if (busyAction === 'checkout' || showCartPaymentModal) return
          onClose()
        }}
      />
      <div className="h-full w-full max-w-md bg-white shadow-2xl flex flex-col">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">
              {phase === 'review' ? 'Review & confirm' : 'Booking cart'}
            </h2>
            <p className="text-xs text-gray-500">
              {phase === 'review'
                ? 'Review available items and choose payment'
                : 'Drafts only — times are not reserved'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (busyAction === 'checkout' || showCartPaymentModal) return
              if (phase === 'review') {
                setPhase('cart')
                return
              }
              onClose()
            }}
            className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"
            aria-label={phase === 'review' ? 'Back to cart' : 'Close'}
          >
            <i className={`fas ${phase === 'review' ? 'fa-arrow-left' : 'fa-times'}`} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
          {loading ? (
            <p className="text-sm text-gray-500">Loading cart…</p>
          ) : phase === 'review' ? (
            <>
              {reviewItems.map((item) => {
                const id = item.id || item.cartItemId
                const services = getCartItemServices(item)
                const total =
                  item.pricingSnapshot?.total ??
                  item.pricing_snapshot?.total ??
                  0
                return (
                  <div key={id} className="rounded-xl border border-gray-200 p-3">
                    <p className="text-sm font-semibold text-gray-900">{getCartItemTitle(item)}</p>
                    <p className="text-xs text-gray-500 mb-2">
                      {services.length} service{services.length === 1 ? '' : 's'}
                      {total != null ? ` · ${formatPrice(total, currency)}` : ''}
                    </p>
                    <ul className="space-y-1.5">
                      {services.map((svc, idx) => {
                        const line = formatCartServiceLine(svc, {
                          showDay: getCartItemDayCount(item) > 1,
                        })
                        return (
                          <li key={`${id}-${idx}`} className="text-xs text-gray-700 border-t border-gray-100 pt-1.5">
                            <span className="font-medium">{line.name}</span>
                            <div className="text-gray-500">{line.subtitle}</div>
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                )
              })}

              <div className="rounded-xl border border-gray-200 p-3 space-y-2">
                <p className="text-sm font-semibold text-gray-900">Payment</p>
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <input
                    type="radio"
                    name="cartPay"
                    checked={paymentMethod === 'cash'}
                    onChange={() => setPaymentMethod('cash')}
                  />
                  Cash / pay at salon
                </label>
                {cardPaymentsAvailable && (
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <input
                    type="radio"
                    name="cartPay"
                    checked={paymentMethod === 'card'}
                    onChange={() => setPaymentMethod('card')}
                  />
                  Card / online
                </label>
                )}
                {cardPaymentsAvailable && paymentMethod === 'card' ? (
                  <p className="text-xs text-amber-700">
                    {isDemoMode()
                      ? 'Demo card payment is simulated locally — nothing is charged.'
                      : 'Each item is reserved, then paid with Stripe. Cancel releases the hold.'}
                  </p>
                ) : null}
                <p className="text-sm font-semibold pt-1">
                  Total: {formatPrice(reviewTotal, currency)}
                </p>
              </div>
            </>
          ) : items.length === 0 ? (
            <p className="text-sm text-gray-500">Your cart is empty.</p>
          ) : (
            <>
            <div className="flex items-center justify-between gap-2 pb-1">
              <button
                type="button"
                onClick={handleSelectAll}
                className="text-xs font-semibold text-primary hover:underline"
              >
                {allSelected ? 'Deselect all' : 'Select all'}
              </button>
              <button
                type="button"
                disabled={busy || !uncheckedIds.length}
                onClick={handleRemoveUnchecked}
                className="text-xs font-semibold text-red-600 hover:underline disabled:opacity-40 disabled:no-underline disabled:cursor-not-allowed"
                title={
                  uncheckedIds.length
                    ? 'Remove all unchecked items'
                    : 'Uncheck items first to remove them'
                }
              >
                Remove all
              </button>
            </div>
            {items.map((item) => {
              const id = String(item.id || item.cartItemId)
              const isChecked = selectedIds.map(String).includes(id)
              const row = errorsByItem.get(id)
              const failed = row && row.ok === false && !isCartItemCheckoutable(row)
              const itemErrors = row?.errors || []
              const offerErrors = getOfferCampaignErrors(itemErrors)
              const services = getCartItemServices(item)
              const serviceRows = matchErrorsToServices(services, itemErrors)
              const showDay = getCartItemDayCount(item) > 1
              const total =
                item.pricingSnapshot?.total ??
                item.pricing_snapshot?.total ??
                row?.pricing?.total
              // User can always collapse; validate auto-opens failed rows via expandedIds
              const expanded = Boolean(expandedIds[id])
              return (
                <div
                  key={id}
                  className={`rounded-xl border p-3 ${failed ? 'border-amber-300 bg-amber-50/60' : 'border-gray-200'}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 flex-1 min-w-0">
                      <input
                        type="checkbox"
                        className="mt-1 h-4 w-4 shrink-0 rounded border-gray-300 text-primary focus:ring-primary cursor-pointer"
                        checked={isChecked}
                        disabled={busy}
                        onChange={() => toggleItemSelected(id)}
                        aria-label={`Select ${getCartItemTitle(item)}`}
                      />
                      <button
                        type="button"
                        className="flex-1 text-left min-w-0"
                        onClick={() => toggleExpanded(id)}
                      >
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-semibold text-gray-900 truncate">
                            {getCartItemTitle(item)}
                          </p>
                          <i className={`fas fa-chevron-${expanded ? 'up' : 'down'} text-[10px] text-gray-400`} />
                        </div>
                        <p className="text-xs text-gray-500">
                          {services.length} service{services.length === 1 ? '' : 's'}
                          {total != null ? ` · ${formatPrice(total, currency)}` : ''}
                          {row?.ok === true ? ' · Available' : ''}
                        </p>
                        {!expanded ? (
                          <p className="text-[11px] text-gray-600 mt-1 line-clamp-2">
                            {getCartItemPreview(item)}
                          </p>
                        ) : null}
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={busy || isChecked}
                      onClick={() => handleRemove(id)}
                      title={isChecked ? 'Uncheck to remove this item' : 'Remove from cart'}
                      className="text-xs text-red-600 hover:underline shrink-0 disabled:opacity-40 disabled:no-underline disabled:cursor-not-allowed"
                    >
                      Remove
                    </button>
                  </div>

                  {expanded ? (
                    <ul className="mt-2 space-y-2">
                      {serviceRows.map(({ service, index, errors: svcErrors }) => {
                        const line = formatCartServiceLine(service, { showDay })
                        const hasErr = svcErrors.length > 0
                        return (
                          <li
                            key={`${id}-svc-${index}`}
                            className={`rounded-lg border px-2.5 py-2 ${
                              hasErr ? 'border-amber-300 bg-white' : 'border-gray-100 bg-gray-50'
                            }`}
                          >
                            <p className="text-xs font-semibold text-gray-900">{line.name}</p>
                            <p className="text-[11px] text-gray-500">{line.subtitle}</p>
                            {svcErrors.map((err, eidx) => (
                              <p key={eidx} className="text-[11px] text-amber-800 mt-0.5">
                                {friendlyCartErrorMessage(err, {
                                  serviceName: line.name,
                                  offerTitle: getCartItemTitle(item),
                                  itemTitle: getCartItemTitle(item),
                                })}
                              </p>
                            ))}
                            <div className="mt-1.5 flex flex-wrap gap-2">
                              <button
                                type="button"
                                className="text-[11px] font-semibold text-primary underline"
                                onClick={() => triggerEdit(item, 'professional', service, svcErrors[0])}
                              >
                                Change pro
                              </button>
                              <button
                                type="button"
                                className="text-[11px] font-semibold text-primary underline"
                                onClick={() => triggerEdit(item, 'datetime', service, svcErrors[0])}
                              >
                                Change time
                              </button>
                              {svcErrors[0] ? (
                                <button
                                  type="button"
                                  className="text-[11px] font-semibold text-primary underline"
                                  onClick={() =>
                                    triggerEdit(
                                      item,
                                      editorForServiceError(svcErrors[0]),
                                      service,
                                      svcErrors[0],
                                    )
                                  }
                                >
                                  Fix issue
                                </button>
                              ) : null}
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                  ) : (failed || offerErrors[0]) && (itemErrors[0] || offerErrors[0]) ? (
                    <p className="mt-2 text-[11px] text-amber-800">
                      {friendlyCartErrorMessage(offerErrors[0] || itemErrors[0], {
                        offerTitle: getCartItemTitle(item),
                        itemTitle: getCartItemTitle(item),
                        serviceName: formatCartServiceLine(services[0] || {}).name,
                      })}
                    </p>
                  ) : null}

                  {expanded && offerErrors[0] ? (
                    <p className="mt-2 text-xs text-amber-800">
                      {friendlyCartErrorMessage(offerErrors[0], {
                        offerTitle: getCartItemTitle(item),
                        itemTitle: getCartItemTitle(item),
                      })}
                    </p>
                  ) : null}
                </div>
              )
            })}
            </>
          )}
          {error ? <p className="text-sm text-red-600">{error}</p> : null}
          {successMsg ? <p className="text-sm text-green-700">{successMsg}</p> : null}
          {checkoutDebugJson ? (
            <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2">
              <div className="flex items-center justify-between gap-2 mb-1">
                <p className="text-[11px] font-semibold text-amber-900">
                  Raw checkout response (for backend)
                </p>
                <button
                  type="button"
                  className="text-[11px] font-semibold text-primary underline"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(checkoutDebugJson)
                      setSuccessMsg('Checkout JSON copied — paste to backend.')
                    } catch {
                      setError('Could not copy. Use the console / Network tab instead.')
                    }
                  }}
                >
                  Copy JSON
                </button>
              </div>
              <pre className="max-h-40 overflow-auto text-[10px] leading-snug text-amber-950 whitespace-pre-wrap break-all">
                {checkoutDebugJson}
              </pre>
            </div>
          ) : null}
        </div>

        <div className="border-t p-4 space-y-2">
          {phase === 'review' ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => setPhase('cart')}
                className="w-full rounded-xl border border-gray-300 py-2.5 text-sm font-semibold text-gray-800 hover:bg-gray-50 disabled:opacity-50"
              >
                Back to cart
              </button>
              <button
                type="button"
                disabled={busy || !reviewItems.length}
                onClick={handleConfirmCheckout}
                className="brand-btn w-full rounded-xl py-2.5 text-sm font-semibold disabled:opacity-50"
              >
                {busyAction === 'checkout'
                  ? 'Please wait…'
                  : `Confirm ${paymentMethod === 'card' ? 'card' : 'cash'} booking`}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={busy || !items.length || !selectedIds.length}
                onClick={handleValidate}
                className="w-full rounded-xl border border-gray-300 py-2.5 text-sm font-semibold text-gray-800 hover:bg-gray-50 disabled:opacity-50"
              >
                {busyAction === 'validate' ? 'Checking…' : 'Check availability'}
              </button>
              <button
                type="button"
                disabled={busy || !items.length || !selectedIds.length}
                onClick={goToReview}
                className="brand-btn w-full rounded-xl py-2.5 text-sm font-semibold disabled:opacity-50"
              >
                {busyAction === 'review'
                  ? 'Please wait…'
                  : selectedIds.length
                    ? `Book selected (${selectedIds.length})`
                    : 'Book available items'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
    ) : null}

    <PaymentModal
      show={showCartPaymentModal}
      onClose={handleCartPaymentClose}
      onSuccess={handleCartPaymentSuccess}
      bookingData={cartPaymentBookingData}
      appointmentData={pendingCartPayment}
      mode="booking"
      feeContext={null}
    />
    </>
  )
}
