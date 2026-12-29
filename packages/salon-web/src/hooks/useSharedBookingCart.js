import { useCallback, useEffect, useRef, useState } from 'react'
import {
  BOOKING_CART_STORAGE_KEY,
  hydrateBookingCart,
  mergeCartItems,
  readBookingCart,
  removeCartService,
} from '../utils/bookingCartUtils'

/**
 * Shared booking cart state used by Services and Professionals pages.
 * Keeps localStorage + window events in sync so professional-first and
 * service-first flows share one cart without changing either entry path.
 */
export default function useSharedBookingCart({
  categories = [],
  specialists = [],
  scrollTargetId = 'services',
} = {}) {
  const [bookingSummary, setBookingSummary] = useState([])
  const [isMobilePanelExpanded, setIsMobilePanelExpanded] = useState(false)
  const hasRestoredFromStorage = useRef(false)
  const stickyPanelRef = useRef(null)

  const clearCart = useCallback(() => {
    setBookingSummary([])
    setIsMobilePanelExpanded(false)
    try {
      localStorage.removeItem(BOOKING_CART_STORAGE_KEY)
    } catch {
      /* no-op */
    }
  }, [])

  const applyBookingSummary = useCallback(
    (parsed) => {
      if (!Array.isArray(parsed) || parsed.length === 0) return false

      const validSummary = parsed.filter((item) => {
        if (!item?.service || !item?.professional) return false
        if (!categories.length || !specialists.length) return true

        const serviceExists = categories.some((cat) =>
          cat.services?.some((s) => String(s.id) === String(item.service.id)),
        )
        const professionalExists =
          item.professional.id === 'any' ||
          specialists.some((s) => String(s.id) === String(item.professional.id))

        return serviceExists && professionalExists
      })

      if (validSummary.length === 0) return false

      setBookingSummary(hydrateBookingCart(validSummary, specialists, categories))
      hasRestoredFromStorage.current = true
      return true
    },
    [categories, specialists],
  )

  useEffect(() => {
    const clearHandler = () => clearCart()
    const restoreHandler = (event) => {
      const detail = event?.detail
      // Explicit empty array = clear (after booking / logout). Do not re-read storage.
      if (Array.isArray(detail) && detail.length === 0) {
        clearCart()
        return
      }
      if (Array.isArray(detail) && detail.length > 0) {
        applyBookingSummary(detail)
        return
      }
      try {
        const raw = localStorage.getItem(BOOKING_CART_STORAGE_KEY)
        if (raw) applyBookingSummary(JSON.parse(raw))
      } catch {
        /* no-op */
      }
    }
    const mergeHandler = (event) => {
      const incoming = event?.detail
      if (!Array.isArray(incoming) || incoming.length === 0) return
      setBookingSummary((prev) => {
        const updated = mergeCartItems(prev, incoming)
        if (prev.length === 0 && updated.length > 0) {
          setIsMobilePanelExpanded(true)
        }
        return hydrateBookingCart(updated, specialists, categories)
      })
      hasRestoredFromStorage.current = true
    }
    const removeHandler = (event) => {
      const serviceId = event?.detail?.serviceId
      if (serviceId == null) return
      setBookingSummary((prev) => removeCartService(prev, serviceId))
    }
    const expandCartHandler = () => {
      setIsMobilePanelExpanded(true)
      requestAnimationFrame(() => {
        document.getElementById(scrollTargetId)?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        })
      })
    }

    window.addEventListener('clearServicesBookingSummary', clearHandler)
    window.addEventListener('restoreServicesBookingSummary', restoreHandler)
    window.addEventListener('mergeServicesBookingSummary', mergeHandler)
    window.addEventListener('removeFromServicesBookingSummary', removeHandler)
    window.addEventListener('expandServicesBookingCart', expandCartHandler)

    return () => {
      window.removeEventListener('clearServicesBookingSummary', clearHandler)
      window.removeEventListener('restoreServicesBookingSummary', restoreHandler)
      window.removeEventListener('mergeServicesBookingSummary', mergeHandler)
      window.removeEventListener('removeFromServicesBookingSummary', removeHandler)
      window.removeEventListener('expandServicesBookingCart', expandCartHandler)
    }
  }, [applyBookingSummary, categories, clearCart, scrollTargetId, specialists])

  // Restore once catalog is ready
  useEffect(() => {
    if (hasRestoredFromStorage.current) return
    if (!categories.length && !specialists.length) return
    try {
      const stored = readBookingCart()
      if (stored.length > 0) {
        if (!applyBookingSummary(stored)) {
          localStorage.removeItem(BOOKING_CART_STORAGE_KEY)
        }
      }
    } catch {
      /* no-op */
    } finally {
      hasRestoredFromStorage.current = true
    }
  }, [applyBookingSummary, categories.length, specialists.length])

  // Persist cart changes (same shape Services uses)
  useEffect(() => {
    if (!hasRestoredFromStorage.current) return
    try {
      if (bookingSummary.length > 0) {
        const dataToSave = bookingSummary.map((item) => ({
          service: {
            id: item.service.id,
            name: item.service.name,
            price: item.service.price,
            duration: item.service.duration,
            description: item.service.description,
            category_id: item.service.category_id,
            category: item.service.category,
          },
          professional: {
            id: item.professional.id,
            reference_id: item.professional.reference_id || null,
            name: item.professional.name,
            image: item.professional.image,
            image_url: item.professional.image_url,
            role: item.professional.role,
            specialty: item.professional.specialty,
            rating: item.professional.rating,
          },
          category: item.category
            ? {
                id: item.category.id,
                name: item.category.name,
                image: item.category.image || null,
              }
            : null,
        }))
        localStorage.setItem(BOOKING_CART_STORAGE_KEY, JSON.stringify(dataToSave))
      } else {
        localStorage.removeItem(BOOKING_CART_STORAGE_KEY)
      }
    } catch {
      /* no-op */
    }
  }, [bookingSummary])

  const handleRemoveFromBooking = useCallback((serviceId) => {
    setBookingSummary((prev) => removeCartService(prev, serviceId))
  }, [])

  const calculateTotal = useCallback(() => {
    return bookingSummary.reduce((sum, item) => {
      const price =
        typeof item.service.price === 'string'
          ? parseFloat(item.service.price)
          : item.service.price || 0
      return sum + price
    }, 0)
  }, [bookingSummary])

  return {
    bookingSummary,
    setBookingSummary,
    isMobilePanelExpanded,
    setIsMobilePanelExpanded,
    stickyPanelRef,
    handleRemoveFromBooking,
    calculateTotal,
    clearCart,
    hasCart: bookingSummary.length > 0,
  }
}
