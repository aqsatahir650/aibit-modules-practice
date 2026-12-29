/**
 * Persist the customer's preferred branch after first signup.
 */

import {
  DEMO_PREFERRED_SALON_KEY,
  DEMO_PROFILE,
  isDemoMode,
} from '../utils/demoMode'
import { api } from './apiClient'

function profileFromPacked(packed) {
  return packed?.profile || packed || null
}

export async function savePreferredSalon(salonId) {
  if (!salonId) {
    return { success: false, error: 'Please select a branch.' }
  }

  if (isDemoMode()) {
    try {
      localStorage.setItem(DEMO_PREFERRED_SALON_KEY, String(salonId))
      sessionStorage.removeItem(DEMO_PREFERRED_SALON_KEY)
    } catch (_) {
      // ignore storage failures
    }
    return {
      success: true,
      profile: { ...DEMO_PROFILE, preferred_salon_id: salonId },
    }
  }

  try {
    await api.updateProfile({ preferred_salon_id: salonId })
    const packed = await api.profile()
    return { success: true, profile: profileFromPacked(packed) }
  } catch (error) {
    return { success: false, error: error?.message || 'Could not save branch.' }
  }
}

export async function fetchPreferredSalonId(userId) {
  if (isDemoMode()) {
    try {
      const local = localStorage.getItem(DEMO_PREFERRED_SALON_KEY)
      if (local) return local
      const session = sessionStorage.getItem(DEMO_PREFERRED_SALON_KEY)
      if (session) {
        try {
          localStorage.setItem(DEMO_PREFERRED_SALON_KEY, session)
          sessionStorage.removeItem(DEMO_PREFERRED_SALON_KEY)
        } catch {
          /* ignore */
        }
        return session
      }
      return null
    } catch {
      return null
    }
  }
  if (!userId) return null
  try {
    const packed = await api.profile()
    const profile = profileFromPacked(packed)
    return profile?.preferred_salon_id || null
  } catch {
    return null
  }
}
