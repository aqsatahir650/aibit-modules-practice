import { getSelectedSalonId } from '../utils/salonScope'
import { api } from './apiClient'

/**
 * Fetch tax policy for the selected salon.
 */
export const getTaxPolicy = async (explicitSalonId = null) => {
  try {
    const salonId = explicitSalonId || getSelectedSalonId()
    if (!salonId) {
      return { enabled: false, percentage: 0 }
    }

    const policies = await api.policies(salonId)
    const row = policies?.tax
    if (!row || !row.tax_enabled) {
      return { enabled: false, percentage: 0 }
    }

    const percentageNumber = Number(row.tax_percentage)
    return {
      enabled: true,
      percentage: Number.isFinite(percentageNumber) ? percentageNumber : 0,
    }
  } catch (error) {
    console.error('❌ Exception in getTaxPolicy:', error)
    return { enabled: false, percentage: 0 }
  }
}
