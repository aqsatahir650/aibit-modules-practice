import { isDemoMode } from '../utils/demoMode'
import { belongsToSalon, getSelectedSalonId } from '../utils/salonScope'
import {
  demoAddNotification,
  demoGetNotifications,
  demoMarkAllNotificationsRead,
  demoMarkNotificationRead,
} from '../utils/demoStore'
import { api } from './apiClient'

function isRead(row) {
  return row?.read === true || row?.read === 1 || row?.read === '1'
}

function normalizeNotification(row) {
  return {
    ...row,
    message: row.body || row.message || '',
    type: row.type || row.data?.type || '',
    related_id:
      row.related_id ||
      row.data?.relatedId ||
      row.data?.appointment_id ||
      row.data?.appointmentId ||
      null,
    data: row.data || null,
    read: isRead(row),
  }
}

function notificationItems(payload) {
  if (Array.isArray(payload)) return payload
  if (Array.isArray(payload?.items)) return payload.items
  return []
}

async function fetchNotifications(limit = 50) {
  const pageSize = Math.min(Math.max(limit || 50, 1), 500)
  const payload = await api.notifications({ page: 1, pageSize })
  return notificationItems(payload).map(normalizeNotification)
}

/**
 * Append salon/admin cancellation note to in-app notification body.
 */
export const appendAdminCancellationReason = (message, adminCancellationReason) => {
  const t = typeof adminCancellationReason === 'string' ? adminCancellationReason.trim() : ''
  if (!t) return message || ''
  const base = message || ''
  return `${base}\n\nReason: ${t}`
}

/**
 * Server creates notifications. Customer clients no-op (demo still stores locally).
 */
export const sendNotification = async (userId, title, message, type, relatedId = null) => {
  try {
    if (isDemoMode()) {
      const notification = demoAddNotification({ title, message, type, relatedId })
      return { success: true, notification }
    }
    return { success: true }
  } catch (error) {
    console.error('❌ Error sending notification:', error)
    return {
      success: false,
      error: error.message || 'Unknown error',
    }
  }
}

export const getNotifications = async (limit = 50, unreadOnly = false, options = {}) => {
  try {
    const salonId = options.salonId || getSelectedSalonId()
    if (isDemoMode()) {
      // Demo notifications often omit salon_id — treat null as brand-wide
      const demoData = demoGetNotifications(limit, unreadOnly).filter((n) => {
        const sid = n?.salon_id ?? n?.salonId
        return sid == null || belongsToSalon(n, salonId)
      })
      return { data: demoData, error: null }
    }

    const items = await fetchNotifications(limit)
    const scoped = items.filter((row) => belongsToSalon(row, salonId))
    const data = unreadOnly ? scoped.filter((row) => !isRead(row)) : scoped
    return { data, error: null }
  } catch (error) {
    console.error('Error fetching notifications:', error)
    return { data: [], error }
  }
}

export const markNotificationAsRead = async (notificationId) => {
  try {
    if (isDemoMode()) {
      demoMarkNotificationRead(notificationId)
      return { success: true, error: null }
    }

    await api.markNotificationRead(notificationId)
    return { success: true }
  } catch (error) {
    console.error('Error marking notification as read:', error)
    return { success: false, error: error.message }
  }
}

export const markAllNotificationsAsRead = async () => {
  try {
    if (isDemoMode()) {
      demoMarkAllNotificationsRead()
      return { success: true, error: null }
    }

    const { data } = await getNotifications(500, true)
    await Promise.all((data || []).map((row) => api.markNotificationRead(row.id).catch(() => null)))
    return { success: true }
  } catch (error) {
    console.error('Error marking all notifications as read:', error)
    return { success: false, error: error.message }
  }
}

export const deleteNotification = async (notificationId) => {
  try {
    if (isDemoMode()) {
      demoMarkNotificationRead(notificationId)
      return { success: true, error: null }
    }

    await api.markNotificationRead(notificationId)
    return { success: true }
  } catch (error) {
    console.error('Error deleting notification:', error)
    return { success: false, error: error.message }
  }
}

export const getUnreadNotificationCount = async (options = {}) => {
  try {
    const salonId = options.salonId || getSelectedSalonId()
    if (isDemoMode()) {
      const demoData = demoGetNotifications(50, true).filter((n) => {
        const sid = n?.salon_id ?? n?.salonId
        return sid == null || belongsToSalon(n, salonId)
      })
      return { count: demoData.length, error: null }
    }

    const { data, error } = await getNotifications(500, true, { salonId })
    if (error) throw error
    return { count: (data || []).length, error: null }
  } catch (error) {
    console.error('Error getting unread notification count:', error)
    return { count: 0, error }
  }
}

export const NOTIFICATION_TYPES = {
  APPOINTMENT_BOOKED: 'appointment_booked',
  APPOINTMENT_UPDATED: 'appointment_updated',
  APPOINTMENT_REASSIGNMENT: 'appointment_reassignment',
  APPOINTMENT_RESCHEDULED: 'appointment_rescheduled',
  APPOINTMENT_CANCELLED: 'appointment_cancelled',
  APPOINTMENT_COMPLETED: 'appointment_completed',
  APPOINTMENT_REMINDER: 'appointment_reminder',
  PAYMENT_SUCCESS: 'payment_success',
  PAYMENT_FAILED: 'payment_failed',
  FAVORITE_ADDED: 'favorite_added',
  FAVORITE_REMOVED: 'favorite_removed',
  PROFILE_CREATED: 'profile_created',
  PROFILE_UPDATED: 'profile_updated',
  SUPPORT_RESOLVED: 'support_resolved',
}
