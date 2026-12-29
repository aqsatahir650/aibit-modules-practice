import React from 'react'
import Navigation from '../Navigation'
import { useNavigationWrapper } from './hooks/useNavigationWrapper'
import NavigationAlertOverlay from './NavigationAlertOverlay'
import RescheduleModalGate from './RescheduleModalGate'

const NavigationWrapper = (props) => {
  const {
    user,
    favorites,
    favoriteAppointments,
    setAuthMode,
    setShowAuth,
  } = props

  const nav = useNavigationWrapper(props)
  const {
    sidebarProps,
    alert,
    setAlert,
    showRescheduleModal,
    setShowRescheduleModal,
    rescheduleStep,
    setRescheduleStep,
    selectedBooking,
    rescheduleBookingData,
    setRescheduleBookingData,
    setRescheduleBookingOverride,
    setRescheduleProfessionalIds,
    allBookings,
    unreadNotificationCount,
    handleRescheduleSubmit,
    specialists,
    categories,
  } = nav

  return (
    <>
      <Navigation
        user={user}
        appointments={allBookings}
        favorites={favorites}
        favoriteAppointments={favoriteAppointments}
        sidebarProps={sidebarProps}
        unreadNotificationCount={unreadNotificationCount}
        onAuthClick={() => {
          setAuthMode('login')
          setShowAuth(true)
        }}
        onAccountClick={() => {
          setAuthMode('login')
          setShowAuth(true)
        }}
      />

      <RescheduleModalGate
        showRescheduleModal={showRescheduleModal}
        selectedBooking={selectedBooking}
        rescheduleBookingData={rescheduleBookingData}
        setRescheduleBookingData={setRescheduleBookingData}
        rescheduleStep={rescheduleStep}
        setRescheduleStep={setRescheduleStep}
        specialists={specialists}
        categories={categories}
        allBookings={allBookings}
        onClose={() => {
          setShowRescheduleModal(false)
          setRescheduleStep(0)
          setRescheduleBookingOverride(null)
          setRescheduleProfessionalIds([])
        }}
        handleRescheduleSubmit={handleRescheduleSubmit}
      />

      <NavigationAlertOverlay alert={alert} setAlert={setAlert} />
    </>
  )
}

export default NavigationWrapper;
