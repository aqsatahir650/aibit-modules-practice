import { getSelectedSalonId } from '../utils/salonScope'
import { api } from './apiClient'

/**
 * Fetch reschedule policy (single global row).
 * Returns policy object with fee, cutoff and max-reschedule settings.
 */
export const getReschedulePolicy = async (explicitSalonId = null) => {
  try {
    const salonId = explicitSalonId || getSelectedSalonId()
    if (!salonId) return null
    const policies = await api.policies(salonId)
    const data = policies?.reschedule
    if (!data) {
      return null
    }

    return {
      feePolicyEnabled: !!data.fee_policy_enabled,
      feeWindowHours: data.fee_window_hours != null ? Number(data.fee_window_hours) : null,
      feePercentage: data.fee_percentage != null ? Number(data.fee_percentage) : null,
      cutoffPolicyEnabled: !!data.cutoff_policy_enabled,
      cutoffHoursBefore: data.cutoff_hours_before != null ? Number(data.cutoff_hours_before) : null,
      maxReschedulesEnabled: !!data.max_reschedules_enabled,
      maxReschedules: data.max_reschedules != null ? Number(data.max_reschedules) : null,
    }
  } catch (error) {
    console.error('❌ Exception in getReschedulePolicy:', error)
    return null
  }
}
