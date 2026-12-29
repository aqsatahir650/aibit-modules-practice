import { useState, useEffect, useRef } from 'react'
import {
  getNotifications,
  getUnreadNotificationCount,
  markNotificationAsRead,
  sendNotification,
  NOTIFICATION_TYPES,
} from '../../../services/notificationService'
import { formatRelativeTime, buildNotificationFromBooking, parseUtcTimestamp } from '../../Dashboard/dashboardUtils'
import { openNotificationDestination } from '../../../utils/notificationNavigation'
import { api, getApiTokens, eventsUrl } from '../../../services/apiClient'
import { isDemoMode } from '../../../utils/demoMode'

export function useNavigationNotifications({
  user,
  salonId,
  salonIdRef,
  allBookings,
  refreshAppointments,
  setBookingFilter,
  setAlert,
}) {
  const [processingNotificationId, setProcessingNotificationId] = useState(null)
  const [dbNotifications, setDbNotifications] = useState([])
  const cancelInFlightRef = useRef(false)

  const [unreadNotificationCount, setUnreadNotificationCount] = useState(() => {
    try {
      const stored = localStorage.getItem('unreadNotificationCount')
      return stored ? parseInt(stored, 10) || 0 : 0
    } catch {
      return 0
    }
  })

  const [readNotifications, setReadNotifications] = useState(() => {
    try {
      const stored = localStorage.getItem('readNotifications')
      return stored ? JSON.parse(stored) : []
    } catch {
      return []
    }
  })

  const [notificationFeed, setNotificationFeed] = useState([])

  const fetchDbNotifications = async () => {
    if (!user?.id) return
    const requestedSalonId = salonIdRef?.current ?? salonId

    try {
      const [result, countResult] = await Promise.all([
        getNotifications(50, false, { salonId: requestedSalonId }),
        getUnreadNotificationCount({ salonId: requestedSalonId }),
      ])

      if (requestedSalonId !== (salonIdRef?.current ?? salonId)) return

      if (countResult && !countResult.error) {
        const nextCount = countResult.count || 0
        setUnreadNotificationCount(nextCount)
        try {
          localStorage.setItem('unreadNotificationCount', String(nextCount))
        } catch (e) {
          console.error('Failed to persist unreadNotificationCount to localStorage (NavigationWrapper):', e)
        }
      }

      if (result.data && Array.isArray(result.data)) {
        const transformed = result.data.map((notif) => ({
          id: notif.id,
          title: notif.title,
          message: notif.message,
          data: notif.data || null,
          type:
            notif.type === 'appointment_booked' ||
            notif.type === 'appointment_confirmed' ||
            notif.type === 'appointment_reassignment' ||
            notif.type === 'appointment_rescheduled'
              ? 'booked'
              : notif.type === 'payment_success' ||
                  (typeof notif.message === 'string' && /refund/i.test(notif.message))
                ? 'payment'
                : notif.type === 'favorite_added'
                  ? 'favorite'
                  : 'other',
          rawType: notif.type,
          timestamp: notif.created_at,
          timeLabel: formatRelativeTime(notif.created_at),
          isRead: notif.read || false,
          relatedId:
            notif.related_id ||
            notif.data?.relatedId ||
            notif.data?.appointment_id ||
            notif.data?.appointmentId ||
            null,
        }))

        setDbNotifications(transformed)
      }
    } catch (error) {
      console.error('Error fetching notifications:', error)
    }
  }

  // Fetch notifications — live stream first, slow poll only if the stream fails
  useEffect(() => {
    setDbNotifications([])
    setUnreadNotificationCount(0)
    fetchDbNotifications()

    let source = null
    let pollId = null
    const startPoll = () => {
      if (pollId) return
      pollId = setInterval(() => {
        if (typeof document !== 'undefined' && document.hidden) return
        fetchDbNotifications()
      }, 60_000)
    }

    let cancelled = false
    const tokens = getApiTokens()
    if (tokens.access) {
      void (async () => {
        try {
          const url = await eventsUrl()
          if (cancelled) return
          source = new EventSource(url)
          source.addEventListener('notification.created', () => fetchDbNotifications())
          source.addEventListener('ready', () => {
            if (pollId) {
              clearInterval(pollId)
              pollId = null
            }
          })
          source.onopen = () => {
            if (pollId) {
              clearInterval(pollId)
              pollId = null
            }
          }
          source.onerror = () => startPoll()
        } catch {
          startPoll()
        }
      })()
    } else {
      startPoll()
    }

    return () => {
      cancelled = true
      source?.close()
      if (pollId) clearInterval(pollId)
    }
  }, [user?.id, salonId])

  // Combine booking notifications with database notifications
  useEffect(() => {
    const readSet = new Set(readNotifications)
    const isRealUser = Boolean(user?.id) && !isDemoMode()

    const dbRelatedIds = new Set(
      (dbNotifications || [])
        .map((n) => n.relatedId || n.related_id || n.data?.appointment_id || n.data?.relatedId)
        .filter(Boolean)
        .map(String)
    )

    const bookingNotifications = isRealUser
      ? []
      : (allBookings || [])
          .filter((b) => !dbRelatedIds.has(String(b.id)))
          .map(buildNotificationFromBooking)
          .filter(Boolean)
          .map((item) => ({
            ...item,
            timeLabel: formatRelativeTime(item.timestamp),
            isRead: readSet.has(item.id),
            source: 'booking',
          }))

    const allNotifications = [...bookingNotifications, ...dbNotifications]
      .sort((a, b) => {
        const dateA = (parseUtcTimestamp(a.timestamp) || new Date(0)).getTime()
        const dateB = (parseUtcTimestamp(b.timestamp) || new Date(0)).getTime()
        return dateB - dateA
      })
      .map((item) => ({
        ...item,
        isRead: item.isRead || readSet.has(item.id),
      }))

    setNotificationFeed(allNotifications)

    const existingIds = new Set(allNotifications.map((item) => item.id))
    const filteredRead = readNotifications.filter((id) => existingIds.has(id))
    const hasChanged =
      filteredRead.length !== readNotifications.length ||
      filteredRead.some((id, index) => id !== readNotifications[index])
    if (hasChanged) {
      setReadNotifications(filteredRead)
    }
  }, [allBookings, dbNotifications, readNotifications, user?.id])

  useEffect(() => {
    try {
      localStorage.setItem('readNotifications', JSON.stringify(readNotifications))
    } catch (error) {
      console.error('Failed to store read notifications', error)
    }
  }, [readNotifications])

  const markAllNotificationsRead = async () => {
    setNotificationFeed((prev) => prev.map((notification) => ({ ...notification, isRead: true })))

    const allIds = notificationFeed.map((n) => n.id)
    setReadNotifications(allIds)

    try {
      const unreadDbNotifications = dbNotifications.filter((n) => !n.isRead)
      await Promise.all(unreadDbNotifications.map((notif) => markNotificationAsRead(notif.id)))

      if (user?.id) {
        await fetchDbNotifications()
        setUnreadNotificationCount(0)
      }

      window.dispatchEvent(new CustomEvent('notificationsMarkedAsRead'))
    } catch (error) {
      console.error('Error marking notifications as read:', error)
    }
  }

  const handleNotificationClick = async (notification) => {
    if (!notification) return

    if (!notification.isRead && notification.id) {
      setNotificationFeed((prev) =>
        prev.map((item) => (item.id === notification.id ? { ...item, isRead: true } : item))
      )
      setReadNotifications((prev) => (prev.includes(notification.id) ? prev : [...prev, notification.id]))
      try {
        await markNotificationAsRead(notification.id)
        await fetchDbNotifications()
      } catch (error) {
        console.warn('Failed to mark notification as read:', error)
      }
    }

    if (setBookingFilter) {
      openNotificationDestination(notification, { setBookingFilter })
    }
  }

  const handleKeepAppointment = async (notification) => {
    if (!notification?.id) return
    setReadNotifications((prev) => (prev.includes(notification.id) ? prev : [...prev, notification.id]))
    setDbNotifications((prev) =>
      (prev || []).map((item) => (item.id === notification.id ? { ...item, isRead: true } : item))
    )
    try {
      window.dispatchEvent(new CustomEvent('notificationsMarkedAsRead'))
    } catch (_) {
      // ignore
    }
    markNotificationAsRead(notification.id).catch((error) => {
      console.error('Error keeping appointment from notification:', error)
    })
  }

  const handleDeclineReassignment = async (notification) => {
    if (!user?.id || !notification?.relatedId) return
    if (cancelInFlightRef.current || processingNotificationId) return

    setProcessingNotificationId(notification.id)
    setAlert({
      show: true,
      type: 'confirm',
      title: 'Cancel appointment?',
      message:
        'Because the salon changed your booking, cancelling issues a full refund for card payments (no cancellation fee).\n\nDo you want to cancel this appointment?',
      confirmText: 'Cancel Appointment',
      cancelText: 'Keep Appointment',
      loading: false,
      loadingText: 'Cancelling…',
      onCancel: () => {
        if (cancelInFlightRef.current) return
        setProcessingNotificationId(null)
        setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null, loading: false })
      },
      onConfirm: async () => {
        if (cancelInFlightRef.current) return
        cancelInFlightRef.current = true
        setAlert((prev) => ({
          ...prev,
          loading: true,
          loadingText: 'Cancelling…',
          onCancel: null,
        }))
        try {
          const appointmentId = notification.relatedId
          const { cancelAppointmentAfterAdminChange } = await import('../../../services/cancelFromAdminChangeService')
          const result = await cancelAppointmentAfterAdminChange(appointmentId)
          if (!result.success) {
            setAlert({
              show: true,
              type: 'error',
              title: 'Error',
              message: result.error || 'Failed to cancel appointment.',
              loading: false,
            })
            return
          }

          if (notification?.id) {
            await markNotificationAsRead(notification.id)
          }

          const refundNote = result.refunded
            ? ` A full refund of $${Number(result.refundAmountUSD || 0).toFixed(2)} has been processed.`
            : result.refundError
              ? ' Your appointment was cancelled; refund needs salon follow-up.'
              : ''

          await sendNotification(
            user.id,
            'Appointment Cancelled',
            `You cancelled after the salon changed your booking.${refundNote}`,
            NOTIFICATION_TYPES.APPOINTMENT_CANCELLED,
            appointmentId
          )

          if (refreshAppointments) await refreshAppointments()
          await fetchDbNotifications()

          setAlert({
            show: true,
            type: 'success',
            title: 'Appointment Cancelled',
            message: result.refunded
              ? `Your appointment has been cancelled. A full refund of $${Number(result.refundAmountUSD || 0).toFixed(2)} has been initiated and will be returned to your original payment method.`
              : 'Your appointment has been cancelled.',
            loading: false,
          })
        } catch (error) {
          console.error('Error declining reassignment:', error)
          setAlert({
            show: true,
            type: 'error',
            title: 'Error',
            message: 'Failed to cancel appointment. Please try again.',
            loading: false,
          })
        } finally {
          cancelInFlightRef.current = false
          setProcessingNotificationId(null)
        }
      },
    })
  }

  return {
    notificationFeed,
    dbNotifications,
    unreadNotificationCount,
    readNotifications,
    processingNotificationId,
    fetchDbNotifications,
    markAllNotificationsRead,
    handleNotificationClick,
    handleKeepAppointment,
    handleDeclineReassignment,
  }
}
