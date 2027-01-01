import React, { useEffect, useState, useRef } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import AlertModal from './AlertModal'
import SpecialistModal from './SpecialistModal'
import ProfileTab from './Dashboard/ProfileTab'
import SettingsTab from './Dashboard/SettingsTab'
import ForgotPasswordModal from './ForgotPasswordModal'
import SupportLog from './Dashboard/SupportLog'
import DeactivateAccountModal from './Dashboard/DeactivateAccountModal'
import DashboardHeader from './Dashboard/DashboardHeader'
import DashboardTabs from './Dashboard/DashboardTabs'
import { useDashboardProfile } from './Dashboard/hooks/useDashboardProfile'
import { useDashboardBookings } from './Dashboard/hooks/useDashboardBookings'
import {
  getAllServices,
  formatRelativeTime,
  parseUtcTimestamp,
  buildNotificationFromBooking,
  formatDateForDisplay,
  formatTimeFromDB,
  formatTimeForDisplay,
  calculateBookingTotal,
  calculateBookingDuration,
  getPaymentStatus,
  isAppointmentExpired,
  isAppointmentAtLeastOneHourAway,
} from './Dashboard/dashboardUtils'
import {
  sendNotification,
  NOTIFICATION_TYPES,
  getNotifications,
  markNotificationAsRead,
  getUnreadNotificationCount,
  appendAdminCancellationReason,
} from '../services/notificationService'
import { openNotificationDestination } from '../utils/notificationNavigation'
import { useCurrency } from '../contexts/CurrencyContext'
import { useSalon } from '../contexts/SalonContext'
import { belongsToSalon } from '../utils/salonScope'
import { getUserAppointments } from '../services/appointmentService'
import { isDemoMode } from '../utils/demoMode'

const Dashboard = ({
  bookings,
  setBookings,
  appointments,
  setAppointments,
  favorites,
  toggleFavorite,
  specialists,
  categories,
  services,
  onBookNow,
  refreshProfessionals,
  favoriteAppointments,
  setFavoriteAppointments,
  favoriteServicesWithAssociations,
  favoriteProfessionalsWithAssociations,
  cancellationPolicy,
  reschedulePolicy,
}) => {
  const { user, profile, signOut, refreshProfile } = useAuth()
  const { currency } = useCurrency()
  const { salonId } = useSalon()
  const salonIdRef = useRef(salonId)
  salonIdRef.current = salonId
  const cancelInFlightRef = useRef(false)
  const location = useLocation()
  const navigate = useNavigate()

  const getInitialTab = () => {
    const params = new URLSearchParams(location.search)
    const tab = params.get('tab')
    const validTabs = ['profile', 'support', 'settings']
    return validTabs.includes(tab) ? tab : 'profile'
  }

  const [activeTab, setActiveTab] = useState(() => {
    const params = new URLSearchParams(location.search)
    const tab = params.get('tab')
    const validTabs = ['profile', 'support', 'settings']
    return validTabs.includes(tab) ? tab : 'profile'
  })

  useEffect(() => {
    const nextTab = getInitialTab()
    setActiveTab((prev) => (prev === nextTab ? prev : nextTab))
  }, [location.search])

  // Shared UI Modal States
  const [selectedFavoriteSpecialist, setSelectedFavoriteSpecialist] = useState(null)
  const [showFavoriteModal, setShowFavoriteModal] = useState(false)
  const [favoriteTab, setFavoriteTab] = useState('staff')
  const [alert, setAlert] = useState({
    show: false,
    type: 'info',
    title: '',
    message: '',
    onConfirm: null,
    onCancel: null,
    loading: false,
    loadingText: '',
  })
  const [showForgotFromSettings, setShowForgotFromSettings] = useState(false)

  const accountEmail = String(user?.email || profile?.email || '').trim().toLowerCase()

  const handleForgotCurrentPassword = () => {
    if (!accountEmail) {
      setAlert({
        show: true,
        type: 'error',
        title: 'Email unavailable',
        message: 'We could not find an email on your account. Please try again or contact support.',
        onConfirm: null,
        onCancel: null,
        loading: false,
      })
      return
    }

    setAlert({
      show: true,
      type: 'confirm',
      title: 'Forgot current password?',
      message: `We'll email a code to ${accountEmail}. After you reset your password, you'll sign in again.`,
      confirmText: 'Continue',
      cancelText: 'Cancel',
      onConfirm: () => {
        setAlert({
          show: false,
          type: 'info',
          title: '',
          message: '',
          onConfirm: null,
          onCancel: null,
          loading: false,
        })
        setShowForgotFromSettings(true)
      },
      onCancel: () =>
        setAlert({
          show: false,
          type: 'info',
          title: '',
          message: '',
          onConfirm: null,
          onCancel: null,
          loading: false,
        }),
      loading: false,
    })
  }

  // Encapsulated Profile & Account Hook
  const {
    profileData,
    setProfileData,
    saved,
    setSaved,
    uploadingImage,
    imagePreview,
    setImagePreview,
    handleProfileChange,
    handleProfileFieldsChange,
    handleImageUpload,
    handleSaveProfile,
    getInitials,
    showChangePassword,
    setShowChangePassword,
    passwordData,
    setPasswordData,
    passwordErrors,
    setPasswordErrors,
    passwordSuccess,
    passwordLoading,
    passwordError,
    passwordMode,
    handlePasswordChange,
    handlePasswordSubmit,
    showDeactivateModal,
    setShowDeactivateModal,
    deactivatePassword,
    setDeactivatePassword,
    deactivatePasswordError,
    setDeactivatePasswordError,
    verifyingDeactivatePassword,
    handleDeactivateAccount,
    handleDeactivatePasswordSubmit,
    performDeactivation,
    handleLogout,
  } = useDashboardProfile({
    user,
    profile,
    refreshProfile,
    signOut,
    setAlert,
    navigate,
  })

  // Encapsulated Bookings Lifecycle Hook
  const {
    bookingFilter,
    setBookingFilter,
    refreshingAppointments,
    refreshAppointments,
    allBookings,
    upcomingBookings,
    completedBookings,
    cancelledBookings,
    missedBookings,
    getFilteredBookings,
    canCancelAppointment,
    getRescheduleCountFromNotes,
    canRescheduleAppointment,
    getCancellationFeeInfo,
    getCancelBlockReason,
    getRescheduleBlockReason,
    getRescheduleFeeInfo,
    handleCancelAppointment,
    handleRemoveBooking,
    handleClearAllCancelled,
    collapsedBookings,
    setCollapsedBookings,
    toggleBookingCollapse,
    handleReschedule,
    handleRescheduleSubmit,
    handleChangeProfessionalSubmit,
    selectedBooking,
    setSelectedBooking,
    showReviewForBooking,
    setShowReviewForBooking,
    reviewData,
    setReviewData,
    submittingReviewBookingId,
    setSubmittingReviewBookingId,
    toggleReview,
    handleReviewRating,
    handleReviewComment,
    handleSubmitReview,
    handleBookAgain,
    showRescheduleModal,
    setShowRescheduleModal,
    rescheduleStep,
    setRescheduleStep,
    rescheduleBookingOverride,
    setRescheduleBookingOverride,
    rescheduleProfessionalIds,
    setRescheduleProfessionalIds,
  } = useDashboardBookings({
    user,
    bookings,
    setBookings,
    appointments,
    setAppointments,
    salonId,
    salonIdRef,
    cancellationPolicy,
    reschedulePolicy,
    currency,
    specialists,
    setAlert,
    onBookNow,
    refreshProfessionals,
    navigate,
    setFavoriteAppointments,
    location,
  })

  // Notifications State & Logic
  const [processingNotificationId, setProcessingNotificationId] = useState(null)
  const [notificationFeed, setNotificationFeed] = useState([])
  const [dbNotifications, setDbNotifications] = useState([])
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

  const markAllNotificationsRead = async () => {
    try {
      const unreadIds = dbNotifications.filter((n) => !n.isRead).map((n) => n.id)
      for (const id of unreadIds) {
        await markNotificationAsRead(id)
      }
      setDbNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })))
      const allNotificationIds = notificationFeed.map((n) => n.id)
      setReadNotifications(allNotificationIds)
      setUnreadNotificationCount(0)
      try {
        localStorage.setItem('readNotifications', JSON.stringify(allNotificationIds))
        localStorage.setItem('unreadNotificationCount', '0')
      } catch (e) {
        console.error('Failed to update localStorage for read notifications:', e)
      }
    } catch (error) {
      console.error('Error marking notifications as read:', error)
    }
  }

  const fetchDbNotifications = async () => {
    if (!user?.id) return
    const requestedSalonId = salonIdRef.current

    try {
      // Fetch notifications and unread count in parallel
      const [result, countResult] = await Promise.all([
        getNotifications(50, false, { salonId: requestedSalonId }),
        getUnreadNotificationCount({ salonId: requestedSalonId })
      ])

      if (requestedSalonId !== salonIdRef.current) return
      
      // Update unread count from database
      if (countResult && !countResult.error) {
        const nextCount = countResult.count || 0
        setUnreadNotificationCount(nextCount)
        try {
          localStorage.setItem('unreadNotificationCount', String(nextCount))
        } catch (e) {
          console.error('Failed to persist unreadNotificationCount to localStorage:', e)
        }
      }
      
      if (result.data && Array.isArray(result.data)) {
        // Transform database notifications to match notificationFeed format
        const transformed = result.data.map(notif => ({
          id: notif.id,
          title: notif.title,
          message: notif.message,
          data: notif.data || null,
          // Keep a UI category for coloring/icons, but preserve raw type for actions.
          type:
            (notif.type === 'appointment_booked' ||
              notif.type === 'appointment_confirmed' ||
              notif.type === 'appointment_reassignment' ||
              notif.type === 'appointment_rescheduled')
              ? 'booked'
              : (notif.type === 'payment_success' ||
                  // If cancellation message includes a refund, show it as a payment-type notification.
                  (typeof notif.message === 'string' && /refund/i.test(notif.message)))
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
            null
        }))
        setDbNotifications(transformed)
        console.log('✅ Fetched', transformed.length, 'notifications,', countResult.count || 0, 'unread')
      }
    } catch (error) {
      console.error('Error fetching notifications:', error)
    }
  }

  const handleKeepAppointment = async (notification) => {
    if (!notification?.id) return
    // Instant UI via readNotifications (hides Keep/Cancel immediately)
    setReadNotifications((prev) => (prev.includes(notification.id) ? prev : [...prev, notification.id]))
    setDbNotifications((prev) =>
      (prev || []).map((item) =>
        item.id === notification.id ? { ...item, isRead: true } : item,
      ),
    )
    markNotificationAsRead(notification.id).catch((error) => {
      console.error('Error keeping appointment from notification:', error)
    })
  }

  const handleNotificationClick = async (notification) => {
    if (!notification) return

    if (!notification.isRead && notification.id) {
      setReadNotifications((prev) => (prev.includes(notification.id) ? prev : [...prev, notification.id]))
      try {
        await markNotificationAsRead(notification.id)
        await fetchDbNotifications()
      } catch (error) {
        console.warn('Failed to mark notification as read:', error)
      }
    }

    openNotificationDestination(notification, { setBookingFilter })
  }

  const handleDeclineReassignment = async (notification) => {
    if (!user?.id) return
    const appointmentId = notification?.relatedId
    if (!appointmentId) return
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
          const { cancelAppointmentAfterAdminChange } = await import('../services/cancelFromAdminChangeService')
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

          const appointmentsResult = await getUserAppointments(user.id, { upcomingOnly: false })
          if (appointmentsResult.success) {
            setAppointments(appointmentsResult.data || [])
          }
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

  // Fetch notifications from database
  useEffect(() => {
    setDbNotifications([])
    setUnreadNotificationCount(0)
    fetchDbNotifications()
    // Refresh notifications every 30 seconds
    const interval = setInterval(fetchDbNotifications, 30000)
    return () => clearInterval(interval)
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
      : (bookings || [])
          .filter((b) => belongsToSalon(b, salonId))
          .filter((b) => !dbRelatedIds.has(String(b.id)))
          .map(buildNotificationFromBooking)
          .filter(Boolean)
          .map(item => ({
            ...item,
            timeLabel: formatRelativeTime(item.timestamp),
            isRead: readSet.has(item.id),
            source: 'booking'
          }))

    // Combine and sort by timestamp (newest first)
    const allNotifications = [...bookingNotifications, ...dbNotifications]
      .sort((a, b) => {
        const dateA = (parseUtcTimestamp(a.timestamp) || new Date(0)).getTime()
        const dateB = (parseUtcTimestamp(b.timestamp) || new Date(0)).getTime()
        return dateB - dateA
      })
      .map(item => ({
      ...item,
        isRead: item.isRead || readSet.has(item.id)
      }))

    setNotificationFeed(allNotifications)

    // Clean up read notifications that no longer exist
    const existingIds = new Set(allNotifications.map(item => item.id))
    const filteredRead = readNotifications.filter(id => existingIds.has(id))
    const hasChanged =
      filteredRead.length !== readNotifications.length ||
      filteredRead.some((id, index) => id !== readNotifications[index])
    if (hasChanged) {
      setReadNotifications(filteredRead)
    }
  }, [bookings, dbNotifications, readNotifications, salonId])

  useEffect(() => {
    try {
      localStorage.setItem('readNotifications', JSON.stringify(readNotifications))
    } catch (error) {
      console.error('Failed to store read notifications', error)
    }
  }, [readNotifications])


  // Favorite associations
  const allServicesList = services && services.length > 0 ? services : getAllServices(categories || [])

  const favoriteServices = React.useMemo(() => {
    // Only show favs that exist in THIS branch catalog (same id at another branch OK).
    const catalogIds = new Set((allServicesList || []).map((s) => String(s.id)))
    const favIds = (favorites?.services || []).map((id) => String(id))
    const list = Array.isArray(favoriteServicesWithAssociations)
      ? favoriteServicesWithAssociations.filter((s) =>
          catalogIds.has(String(s.id || s.service_id)),
        )
      : []
    const existingIds = new Set(list.map((s) => String(s.id || s.service_id)))

    for (const favId of favIds) {
      if (!existingIds.has(favId) && catalogIds.has(favId)) {
        const found = allServicesList.find((s) => String(s.id) === favId)
        if (found) {
          list.push({
            ...found,
            id: String(found.id),
            service_id: String(found.id),
            name: found.name || 'Service',
            price_from: found.price_from ?? found.price ?? 0,
            duration_minutes: found.duration_minutes ?? found.duration ?? 60,
            is_active: found.is_active ?? 1,
            isDeactivated: Boolean(found.isDeactivated || found.is_active === 0 || found.is_active === false),
            associatedProfessional: null,
            associatedProfessionalDeactivated: false,
          })
          existingIds.add(favId)
        }
      }
    }
    return list.filter((item) => favIds.includes(String(item.id || item.service_id)))
  }, [favoriteServicesWithAssociations, favorites?.services, allServicesList])

  const favoriteSpecialists = React.useMemo(() => {
    // Professionals are branch-scoped — hide favs not on this location's staff list.
    const catalogIds = new Set((specialists || []).map((p) => String(p.id)))
    const favIds = (favorites?.specialists || []).map((id) => String(id))
    const list = Array.isArray(favoriteProfessionalsWithAssociations)
      ? favoriteProfessionalsWithAssociations.filter((p) =>
          catalogIds.has(String(p.id || p.professional_id)),
        )
      : []
    const existingIds = new Set(list.map((p) => String(p.id || p.professional_id)))

    for (const favId of favIds) {
      if (!existingIds.has(favId) && catalogIds.has(favId)) {
        const found = (specialists || []).find((s) => String(s.id) === favId)
        if (found) {
          list.push({
            ...found,
            id: String(found.id),
            professional_id: String(found.id),
            name: found.name || 'Professional',
            role: found.role || found.specialty || '',
            specialty: found.specialty || found.role || '',
            image: found.image || found.image_url || null,
            image_url: found.image_url || found.image || null,
            rating: found.rating ?? 0,
            reviewCount: found.reviewCount ?? found.review_count ?? 0,
            is_active: found.is_active ?? 1,
            isDeactivated: Boolean(found.isDeactivated || found.is_active === 0 || found.is_active === false),
            associatedServices: [],
          })
          existingIds.add(favId)
        }
      }
    }
    return list.filter((item) => favIds.includes(String(item.id || item.professional_id)))
  }, [favoriteProfessionalsWithAssociations, favorites?.specialists, specialists])

  // Refresh favorite appointments when Dashboard mounts or when navigating to it
  useEffect(() => {
    const refreshFavoriteAppointments = async () => {
      if (!user?.id || !setFavoriteAppointments) return
      try {
        const { getFavoriteAppointments } = await import('../services/favoritesService')
        const appointmentsResult = await getFavoriteAppointments(user.id)
        if (appointmentsResult.data) {
          setFavoriteAppointments(appointmentsResult.data || [])
          console.log('✅ Refreshed favorite appointments:', appointmentsResult.data.length)
        }
      } catch (error) {
        console.error('Error refreshing favorite appointments:', error)
      }
    }
    refreshFavoriteAppointments()
  }, [user?.id, setFavoriteAppointments])

  return (
    <div className="min-h-screen bg-[var(--page-bg,#F5F8FF)]">
      {/* Navbar comes from App NavigationWrapper — same on home and dashboard */}
      <div className="pt-16 sm:pt-20 w-full max-w-full overflow-x-hidden">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-8 w-full">
          {/* Header */}
          <DashboardHeader
            profileData={profileData}
            imagePreview={imagePreview}
            uploadingImage={uploadingImage}
            activeTab={activeTab}
            handleImageUpload={handleImageUpload}
            getInitials={getInitials}
            profile={profile}
            user={user}
          />

          {/* Tabs */}
          <div className="bg-white rounded-xl shadow-lg mb-6">
            <DashboardTabs activeTab={activeTab} setActiveTab={setActiveTab} />

            {/* Profile Tab */}
            {activeTab === 'profile' && (
              <ProfileTab
                profileData={profileData}
                handleProfileChange={handleProfileChange}
                onProfileFieldsChange={handleProfileFieldsChange}
                handleSaveProfile={handleSaveProfile}
                saved={saved}
              />
            )}

            {/* Keep Support Log mounted so tab switches don't reload */}
            <div className={activeTab === 'support' ? 'block' : 'hidden'} aria-hidden={activeTab !== 'support'}>
              <SupportLog isActive={activeTab === 'support'} />
            </div>

            {/* Settings Tab */}
            {activeTab === 'settings' && (
              <SettingsTab
                showChangePassword={showChangePassword}
                setShowChangePassword={setShowChangePassword}
                passwordData={passwordData}
                passwordErrors={passwordErrors}
                passwordSuccess={passwordSuccess}
                passwordLoading={passwordLoading}
                passwordError={passwordError}
                handlePasswordChange={handlePasswordChange}
                handlePasswordSubmit={handlePasswordSubmit}
                handleDeactivateAccount={handleDeactivateAccount}
                handleLogout={handleLogout}
                onDeclineReassignment={handleDeclineReassignment}
                onKeepAppointment={handleKeepAppointment}
                passwordMode={passwordMode}
                onForgotCurrentPassword={handleForgotCurrentPassword}
              />
            )}
          </div>
        </div>
      </div>

      {/* Reschedule Modal - Now handled by BookingModal in App.jsx */}


      {/* Deactivate Account Password Modal */}
      <DeactivateAccountModal
        showDeactivateModal={showDeactivateModal}
        setShowDeactivateModal={setShowDeactivateModal}
        deactivatePassword={deactivatePassword}
        setDeactivatePassword={setDeactivatePassword}
        deactivatePasswordError={deactivatePasswordError}
        setDeactivatePasswordError={setDeactivatePasswordError}
        verifyingDeactivatePassword={verifyingDeactivatePassword}
        handleDeactivatePasswordSubmit={handleDeactivatePasswordSubmit}
              />

      {showForgotFromSettings && accountEmail && (
        <ForgotPasswordModal
          lockedEmail={accountEmail}
          onClose={() => setShowForgotFromSettings(false)}
        />
      )}

      <AlertModal
        show={alert.show}
        type={alert.type}
        title={alert.title}
        message={alert.message}
        confirmText={alert.confirmText || (alert.type === 'confirm' ? 'Continue' : 'OK')}
        cancelText={alert.cancelText || 'Cancel'}
        loading={!!alert.loading}
        loadingText={alert.loadingText || 'Please wait…'}
        onConfirm={() => {
          if (alert.loading) return
          if (alert.onConfirm) {
            alert.onConfirm()
          } else {
            setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null, loading: false })
          }
        }}
        onCancel={
          alert.loading
            ? undefined
            : alert.onCancel || (() => setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null, loading: false }))
        }
      />

      {/* Favorite Specialist Modal */}
      {showFavoriteModal && selectedFavoriteSpecialist && (
        <SpecialistModal
          specialist={selectedFavoriteSpecialist}
          favorites={favorites?.specialists || []}
          categories={categories}
          onClose={() => {
            setShowFavoriteModal(false)
            setSelectedFavoriteSpecialist(null)
          }}
          onFavoriteClick={() => toggleFavorite('specialists', selectedFavoriteSpecialist.id)}
          onViewCart={() => {
            setShowFavoriteModal(false)
            setSelectedFavoriteSpecialist(null)
            // Cart already persisted — go home sticky sidebar so they can add more services.
            // Avoid onBookNow/scrollToServices (opens All Services /services).
            sessionStorage.setItem('keepBookingCart', '1')
            navigate('/', { state: { scrollTo: 'services', scrollNonce: Date.now() } })
          }}
        />
      )}
    </div>
  )
}

export default Dashboard

