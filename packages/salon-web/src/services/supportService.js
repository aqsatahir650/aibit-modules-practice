import { isDemoMode } from '../utils/demoMode'
import { demoGetSupportRequests } from '../utils/demoStore'
import { api } from './apiClient'

/**
 * Fetch all support requests for the current user
 */
export const getUserSupportRequests = async () => {
  try {
    if (isDemoMode()) {
      return demoGetSupportRequests()
    }

    const data = await api.support()
    return Array.isArray(data) ? data : data?.items || []
  } catch (error) {
    console.error('Error in getUserSupportRequests:', error)
    throw error
  }
}

/**
 * Format date for display
 */
export const formatSupportDate = (dateString) => {
  if (!dateString) return 'Recently'

  const date = new Date(dateString)
  const now = new Date()

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const requestDate = new Date(date.getFullYear(), date.getMonth(), date.getDate())

  const diffTime = today - requestDate
  const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24))

  if (diffDays === 0) return 'Today'
  if (diffDays === 1) return 'Yesterday'
  if (diffDays < 7) return `${diffDays} days ago`
  if (diffDays < 30) return `${Math.floor(diffDays / 7)} weeks ago`
  return date.toLocaleDateString()
}

/**
 * Get status badge color
 */
export const getStatusColor = (status) => {
  switch (status?.toLowerCase()) {
    case 'pending':
      return '#F59E0B'
    case 'in_progress':
      return '#3B82F6'
    case 'resolved':
      return '#10B981'
    case 'closed':
      return '#6B7280'
    default:
      return '#6B7280'
  }
}
