/**
 * Backend persistent booking cart (no slot locks).
 * Source of truth for committed draft lines on website.
 * Try Demo: cart lives in localStorage via demoStore (never hits the API).
 */

import { apiUrl, getApiTokens, ensureValidSession } from './apiClient'
import {
  captureGuestCartTokenFromResponse,
  clearGuestCartToken,
  getGuestCartToken,
} from '../utils/guestCartToken'
import { getSelectedSalonId } from '../utils/salonScope'
import { isDemoMode } from '../utils/demoMode'
import {
  demoAddCartItem,
  demoCheckoutCart,
  demoClearCart,
  demoGetCart,
  demoRemoveCartItem,
  demoUpdateCartItem,
  demoValidateCart,
} from '../utils/demoStore'

const CART_CHANGED_EVENT = 'timeless:cart-changed'

export function notifyCartChanged(detail = {}) {
  try {
    window.dispatchEvent(new CustomEvent(CART_CHANGED_EVENT, { detail }))
  } catch {
    /* no-op */
  }
}

export function subscribeCartChanged(handler) {
  window.addEventListener(CART_CHANGED_EVENT, handler)
  return () => window.removeEventListener(CART_CHANGED_EVENT, handler)
}

async function cartFetch(path, { method = 'GET', body, salonId } = {}) {
  await ensureValidSession().catch(() => false)
  const headers = { 'Content-Type': 'application/json' }
  const { access } = getApiTokens()
  if (access) {
    headers.Authorization = `Bearer ${access}`
    // Logged-in: do not also send guest token — dual headers can return a stale guest cart
    // after checkout already removed the booked lines from the user cart.
  } else {
    const guest = getGuestCartToken()
    if (guest) headers['X-Guest-Cart-Token'] = guest
  }
  const resolvedSalon = salonId || getSelectedSalonId()
  if (resolvedSalon) headers['X-Salon-Id'] = resolvedSalon

  const response = await fetch(`${apiUrl()}${path}`, {
    method,
    headers,
    body: body == null ? undefined : JSON.stringify(body),
  })

  const json = await response.json().catch(() => null)
  captureGuestCartTokenFromResponse(response, json)

  if (!response.ok || json?.success === false) {
    const err = new Error(json?.error?.message || `Cart API ${response.status}`)
    err.code = json?.error?.code || null
    err.details = json?.error?.details ?? null
    err.status = response.status
    throw err
  }

  return json?.data ?? json
}

function qs(params = {}) {
  const p = new URLSearchParams()
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') p.set(k, String(v))
  })
  const t = p.toString()
  return t ? `?${t}` : ''
}

export async function getCart(salonId = getSelectedSalonId()) {
  if (isDemoMode()) {
    return normalizeCart(demoGetCart(salonId))
  }
  if (!salonId) return { items: [], guestToken: getGuestCartToken() }
  const data = await cartFetch(`/api/v1/cart${qs({ salonId })}`, { salonId })
  return normalizeCart(data)
}

export async function addCartItem(payload, salonId = payload?.salonId || getSelectedSalonId()) {
  if (isDemoMode()) {
    const data = demoAddCartItem(payload, salonId)
    notifyCartChanged({ type: 'add', salonId })
    return data
  }
  const data = await cartFetch('/api/v1/cart/items', {
    method: 'POST',
    body: payload,
    salonId,
  })
  notifyCartChanged({ type: 'add', salonId })
  return data
}

export async function updateCartItem(itemId, patch, salonId = getSelectedSalonId()) {
  if (isDemoMode()) {
    const data = demoUpdateCartItem(itemId, patch, salonId)
    notifyCartChanged({ type: 'update', salonId, itemId })
    return data
  }
  const data = await cartFetch(`/api/v1/cart/items/${encodeURIComponent(itemId)}`, {
    method: 'PATCH',
    body: patch,
    salonId,
  })
  notifyCartChanged({ type: 'update', salonId, itemId })
  return data
}

export async function removeCartItem(itemId, salonId = getSelectedSalonId()) {
  if (isDemoMode()) {
    const data = demoRemoveCartItem(itemId)
    notifyCartChanged({ type: 'remove', salonId, itemId })
    return data
  }
  const data = await cartFetch(`/api/v1/cart/items/${encodeURIComponent(itemId)}`, {
    method: 'DELETE',
    salonId,
  })
  notifyCartChanged({ type: 'remove', salonId, itemId })
  return data
}

export async function clearCart(salonId = getSelectedSalonId()) {
  if (isDemoMode()) {
    const data = demoClearCart(salonId)
    notifyCartChanged({ type: 'clear', salonId })
    return data
  }
  if (!salonId) return null
  const data = await cartFetch(`/api/v1/cart${qs({ salonId })}`, {
    method: 'DELETE',
    salonId,
  })
  notifyCartChanged({ type: 'clear', salonId })
  return data
}

export async function mergeGuestCart(salonId = getSelectedSalonId(), guestToken = getGuestCartToken()) {
  if (isDemoMode()) return demoGetCart(salonId)
  if (!salonId) return null
  const { access } = getApiTokens()
  if (!access) return null
  const body = { salonId }
  if (guestToken) body.guestToken = guestToken
  const data = await cartFetch('/api/v1/cart/merge', {
    method: 'POST',
    body,
    salonId,
  })
  // Guest lines are now on the user cart — drop token so later GETs use user cart only.
  if (guestToken) clearGuestCartToken()
  notifyCartChanged({ type: 'merge', salonId })
  return normalizeCart(data)
}

export async function validateCart({
  salonId = getSelectedSalonId(),
  itemIds = null,
  paymentMethod = 'cash',
} = {}) {
  if (isDemoMode()) {
    return demoValidateCart({ salonId, itemIds, paymentMethod })
  }
  if (!salonId) throw new Error('salonId required')
  const body = { salonId, paymentMethod }
  if (Array.isArray(itemIds) && itemIds.length) body.itemIds = itemIds
  const data = await cartFetch('/api/v1/cart/validate', {
    method: 'POST',
    body,
    salonId,
  })
  return data
}

export async function checkoutCart({
  salonId = getSelectedSalonId(),
  itemIds,
  paymentMethod = 'cash',
  paymentIntentId = null,
  /** When true, return { data, envelope, status } so empty multi-day checkouts can be diagnosed. */
  includeEnvelope = false,
} = {}) {
  if (!salonId) throw new Error('salonId required')
  if (!Array.isArray(itemIds) || !itemIds.length) {
    throw new Error('Select at least one cart item to checkout')
  }
  if (isDemoMode()) {
    const result = demoCheckoutCart({ salonId, itemIds, paymentMethod })
    notifyCartChanged({ type: 'checkout', salonId })
    if (includeEnvelope) return result
    return result.data
  }
  const body = {
    salonId,
    itemIds,
    paymentMethod,
    paymentIntentId: paymentIntentId || null,
  }
  // Use raw fetch path so we keep the full { success, data } envelope for diagnostics.
  await ensureValidSession().catch(() => false)
  const headers = { 'Content-Type': 'application/json' }
  const { access } = getApiTokens()
  if (access) {
    headers.Authorization = `Bearer ${access}`
  } else {
    const guest = getGuestCartToken()
    if (guest) headers['X-Guest-Cart-Token'] = guest
  }
  const resolvedSalon = salonId || getSelectedSalonId()
  if (resolvedSalon) headers['X-Salon-Id'] = resolvedSalon

  const response = await fetch(`${apiUrl()}/api/v1/cart/checkout`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })
  const envelope = await response.json().catch(() => null)
  captureGuestCartTokenFromResponse(response, envelope)

  if (!response.ok || envelope?.success === false) {
    const err = new Error(envelope?.error?.message || `Cart API ${response.status}`)
    err.code = envelope?.error?.code || null
    err.details = envelope?.error?.details ?? null
    err.status = response.status
    err.envelope = envelope
    throw err
  }

  const data = envelope?.data ?? envelope
  notifyCartChanged({ type: 'checkout', salonId })
  if (includeEnvelope) {
    return { data, envelope, status: response.status }
  }
  return data
}

function normalizeCart(data) {
  if (!data) return { items: [] }
  const items = Array.isArray(data.items)
    ? data.items
    : Array.isArray(data.cart?.items)
      ? data.cart.items
      : Array.isArray(data)
        ? data
        : []
  return {
    ...data,
    items,
    itemCount: data.itemCount ?? data.count ?? items.length,
  }
}

export function getCartItemCount(cart) {
  const items = cart?.items
  return Array.isArray(items) ? items.length : 0
}
