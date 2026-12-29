/** Persist guest cart token for backend-owned cart (no slot lock). */

export const GUEST_CART_TOKEN_KEY = 'timeless_guest_cart_token'

export function getGuestCartToken() {
  try {
    return localStorage.getItem(GUEST_CART_TOKEN_KEY) || null
  } catch {
    return null
  }
}

export function setGuestCartToken(token) {
  if (!token) return
  try {
    localStorage.setItem(GUEST_CART_TOKEN_KEY, String(token))
  } catch {
    /* private mode / quota */
  }
}

export function clearGuestCartToken() {
  try {
    localStorage.removeItem(GUEST_CART_TOKEN_KEY)
  } catch {
    /* no-op */
  }
}

/** Capture token from response header or body.guestToken / data.guestToken */
export function captureGuestCartTokenFromResponse(response, data) {
  try {
    const headerToken =
      typeof response?.headers?.get === 'function'
        ? response.headers.get('X-Guest-Cart-Token') ||
          response.headers.get('x-guest-cart-token')
        : null
    const bodyToken =
      data?.guestToken ||
      data?.guest_token ||
      data?.data?.guestToken ||
      data?.data?.guest_token ||
      null
    const token = headerToken || bodyToken
    if (token) setGuestCartToken(token)
    return token || null
  } catch {
    return null
  }
}
