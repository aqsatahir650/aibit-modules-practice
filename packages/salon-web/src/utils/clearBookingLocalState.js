import { clearPendingBookingDraft } from './pendingBookingDraft'
import { clearAllPackageProfessionalDrafts } from './packageBookingDraft'
import { clearStickyBookingCart } from './bookingCartUtils'

/**
 * Wipe browser-local booking progress so a new session / new account
 * cannot reopen someone else's (or a deleted account's) selections.
 */
export function clearBookingLocalState({ clearCart = true } = {}) {
  clearPendingBookingDraft()
  clearAllPackageProfessionalDrafts()

  try {
    sessionStorage.removeItem('pendingBookOffer')
    sessionStorage.removeItem('dealBookingReturnPath')
  } catch (_) {
    /* ignore */
  }

  if (clearCart) {
    clearStickyBookingCart()
  }
}
