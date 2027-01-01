import React, { Suspense, lazy, useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import AuthModal from '../AuthModal'
import ForgotPasswordModal from '../ForgotPasswordModal'
import FavoriteServiceModal from '../FavoriteServiceModal'
import FavoriteProfessionalModal from '../FavoriteProfessionalModal'
import { canUsePerServiceScheduling } from '../../utils/serviceScheduling'
import { releasePaymentHold } from '../../utils/paymentHoldUtils'
import { clearPendingBookingDraft, savePendingBookingDraft } from '../../utils/pendingBookingDraft'
import { savePackageProfessionalDraft } from '../../utils/packageBookingDraft'
import { getSelectedSalonId } from '../../utils/salonScope'
import PreparingWebsite from '../PreparingWebsite'

// Lazy load modals that aren't needed on initial page load
const BookingModal = lazy(() => import('../BookingModal'))
const ServiceBookingModal = lazy(() => import('../ServiceBookingModal'))
const CategoryModal = lazy(() => import('../CategoryModal'))
const SpecialistModal = lazy(() => import('../SpecialistModal'))
const AlertModal = lazy(() => import('../AlertModal'))
const PaymentModal = lazy(() => import('../PaymentModal'))

const ModalLoadingFallback = () => (
  <PreparingWebsite message="Loading…" />
)

export default function GlobalModals(props) {
  const {
    // Auth
    showAuth,
    setShowAuth,
    authMode,
    setAuthMode,
    handleAuth,
    showForgotPassword,
    setShowForgotPassword,

    // Category modal
    showCategoryPage,
    setShowCategoryPage,
    selectedCategory,
    setSelectedCategory,
    categories,

    // Specialist modal
    showSpecialistProfile,
    setShowSpecialistProfile,
    selectedSpecialist,

    // Booking modals
    showTeamBooking,
    setShowTeamBooking,
    teamBookingStep,
    setTeamBookingStep,
    showServiceBooking,
    setShowServiceBooking,
    serviceBookingStep,
    setServiceBookingStep,
    bookingData,
    setBookingData,
    specialists,
    services,
    allBookingsForConflicts,
    selectedSalon,
    salon,
    confirmBooking,
    continueTeamServicesIntoSharedCart,
    openServiceBookingWithServices,
    setRescheduleGroupBookingId,
    setPendingPackageReschedule,

    // Multi-category booking
    showMultiCategoryBooking,
    setShowMultiCategoryBooking,
    multiCategoryBooking,
    setMultiCategoryBooking,

    // Alert & Payment
    alert,
    setAlert,
    showPaymentModal,
    setShowPaymentModal,
    pendingAppointmentData,
    setPendingAppointmentData,
    paymentMode,
    setPaymentMode,
    rescheduleFeeContext,
    setRescheduleFeeContext,
    setRescheduleAfterFeeBooking,
    handleRescheduleFeePaymentSuccess,
    handleOutstandingFeesPaymentSuccess,
    handlePaymentSuccess,

    // Favorites
    favorites,
    toggleFavorite,
    user,
    setFavoriteAppointments,
    showFavoriteServiceModal,
    setShowFavoriteServiceModal,
    pendingFavoriteService,
    setPendingFavoriteService,
    handleFavoriteServiceConfirm,
    showFavoriteProfessionalModal,
    setShowFavoriteProfessionalModal,
    pendingFavoriteProfessional,
    setPendingFavoriteProfessional,
    handleFavoriteProfessionalConfirm,
  } = props

  const handleFavoriteAppointment = async (booking, isAdding) => {
    if (!user?.id) return

    try {
      const { addAppointmentToFavorites, removeAppointmentFromFavorites } = await import('../../services/favoritesService')

      if (isAdding) {
        const result = await addAppointmentToFavorites(user.id, {
          ...booking,
          salonId: booking?.salonId || booking?.salon_id || getSelectedSalonId(),
          salon_id: booking?.salon_id || booking?.salonId || getSelectedSalonId(),
        })
        if (result.success) {
          setAlert({
            show: true,
            type: 'success',
            title: 'Success',
            message: 'Appointment added to favorites!',
          })
          // Refresh favorite appointments
          const { getFavoriteAppointments } = await import('../../services/favoritesService')
          const appointmentsResult = await getFavoriteAppointments(user.id)
          setFavoriteAppointments(appointmentsResult.data || [])
        } else {
          throw new Error(result.error)
        }
      } else {
        // For removal, we'd need the appointment favorite ID
        // For now, we'll just show a message
        setAlert({
          show: true,
          type: 'info',
          title: 'Info',
          message: 'To remove, go to Favorites > Appointments',
        })
      }
    } catch (error) {
      console.error('Error favoriting appointment:', error)
      throw error
    }
  }

  const location = useLocation()
  const isAuthRoute = [
    '/verify-email',
    '/verify-reset-code',
    '/reset-password',
    '/resetpassword',
    '/app-reset-password',
    '/auth/callback',
  ].some((path) => location.pathname.startsWith(path))

  useEffect(() => {
    if (isAuthRoute) {
      if (showServiceBooking) setShowServiceBooking(false)
      if (showTeamBooking) setShowTeamBooking(false)
      if (showCategoryPage) setShowCategoryPage(false)
      if (showSpecialistProfile) setShowSpecialistProfile(false)
    }
  }, [
    isAuthRoute,
    showServiceBooking,
    showTeamBooking,
    showCategoryPage,
    showSpecialistProfile,
    setShowServiceBooking,
    setShowTeamBooking,
    setShowCategoryPage,
    setShowSpecialistProfile,
  ])

  return (
    <>
      {showAuth && (
        <AuthModal
          mode={authMode}
          onClose={() => setShowAuth(false)}
          onSwitchMode={() => {
            setAuthMode((mode) => {
              const next = mode === 'login' ? 'signup' : 'login'
              if (next === 'signup') {
                clearPendingBookingDraft()
                setShowServiceBooking(false)
                setShowTeamBooking(false)
              }
              return next
            })
          }}
          onAuth={handleAuth}
          onForgotPassword={() => {
            setShowAuth(false)
            setShowForgotPassword(true)
          }}
        />
      )}

      {showForgotPassword && (
        <ForgotPasswordModal
          onClose={() => setShowForgotPassword(false)}
          onBackToLogin={() => {
            setShowForgotPassword(false)
            setAuthMode('login')
            setShowAuth(true)
          }}
        />
      )}

      {showCategoryPage && selectedCategory && !isAuthRoute && (
        <Suspense fallback={<ModalLoadingFallback />}>
          <CategoryModal
            category={selectedCategory}
            onClose={() => {
              setShowCategoryPage(false)
            }}
            favoriteServices={favorites.services}
            onToggleFavorite={(id) => toggleFavorite('services', id)}
            specialists={specialists}
            multiCategoryMode={showMultiCategoryBooking}
            multiCategoryBooking={multiCategoryBooking}
            onServiceSelect={(data) => {
              if (showMultiCategoryBooking) {
                if (data.category && data.services && data.professional) {
                  setMultiCategoryBooking((prev) => {
                    const existingIndex = prev.findIndex((item) => item.category.id === data.category.id)
                    if (existingIndex >= 0) {
                      const updated = [...prev]
                      updated[existingIndex] = {
                        category: data.category,
                        services: data.services.map((service) => ({
                          ...service,
                          professional: data.professional,
                        })),
                      }
                      return updated
                    } else {
                      return [
                        ...prev,
                        {
                          category: data.category,
                          services: data.services.map((service) => ({
                            ...service,
                            professional: data.professional,
                          })),
                        },
                      ]
                    }
                  })
                  setShowCategoryPage(false)
                  setSelectedCategory(null)
                }
              } else {
                if (!data || (Array.isArray(data) && data.length === 0)) return

                if (Array.isArray(data)) {
                  const serviceCategory = categories.find((cat) =>
                    cat.services.some((s) => data.some((selectedService) => selectedService.id === s.id))
                  )
                  setBookingData((prev) => ({
                    ...prev,
                    services: data,
                    serviceCategory: serviceCategory?.name,
                  }))
                  setShowCategoryPage(false)
                  setShowServiceBooking(true)
                  setServiceBookingStep(1)
                }
              }
            }}
            onAddMoreCategories={() => {
              setShowCategoryPage(false)
              setSelectedCategory(null)
            }}
            onProceedToDateTime={() => {
              const allServices = multiCategoryBooking.flatMap((item) =>
                item.services.map((service) => ({
                  ...service,
                  professional: item.professional || service.professional || null,
                  categoryName: item.category.name,
                }))
              )

              const professionals = [
                ...new Set(multiCategoryBooking.flatMap((item) => (item.professional ? [item.professional.id] : []))),
              ]

              const selectedProfessional =
                professionals.length === 1
                  ? specialists.find((s) => s.id === professionals[0]) || { id: professionals[0], name: 'Any Specialist' }
                  : { id: 'any', name: 'Any Specialist' }

              setBookingData((prev) => ({
                ...prev,
                services: allServices,
                specialist: selectedProfessional,
                deal: null,
                discount: 0,
                discountCode: '',
              }))

              setShowCategoryPage(false)
              setShowMultiCategoryBooking(false)
              setShowServiceBooking(true)
              setServiceBookingStep(2)
            }}
          />
        </Suspense>
      )}

      {showSpecialistProfile && selectedSpecialist && !isAuthRoute && (
        <Suspense fallback={<ModalLoadingFallback />}>
          <SpecialistModal
            specialist={selectedSpecialist}
            favorites={favorites.specialists}
            categories={categories}
            onClose={() => setShowSpecialistProfile(false)}
            onFavoriteClick={() => toggleFavorite('specialists', selectedSpecialist.id)}
            onViewCart={() => {
              setShowSpecialistProfile(false)
              // Same flow everywhere we host the sticky cart:
              // Home, Services, and Professionals — stay on page and reveal cart.
              const path = window.location.pathname
              const hasStickyCart =
                path === '/' ||
                path === '' ||
                path === '/services' ||
                path === '/professionals'
              if (!hasStickyCart) {
                // Fallback (e.g. dashboard deep-link): go home services cart
                try {
                  sessionStorage.setItem('keepBookingCart', '1')
                } catch {
                  /* no-op */
                }
                window.location.assign('/#services')
                return
              }
              setTimeout(() => {
                const target =
                  document.getElementById('services') ||
                  document.getElementById('professionals-booking-cart')
                target?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                window.dispatchEvent(new Event('expandServicesBookingCart'))
              }, 50)
            }}
          />
        </Suspense>
      )}

      {showTeamBooking && !isAuthRoute && (
        <Suspense fallback={<ModalLoadingFallback />}>
          <BookingModal
            booking={bookingData}
            setBooking={setBookingData}
            step={teamBookingStep}
            setStep={setTeamBookingStep}
            specialists={specialists}
            categories={categories}
            bookings={allBookingsForConflicts}
            onContinueFromServices={continueTeamServicesIntoSharedCart}
            onClose={() => {
              if (showPaymentModal) return
              setShowTeamBooking(false)
              setTeamBookingStep(1)
              clearPendingBookingDraft()
              setBookingData((prev) => ({
                ...prev,
                deal: null,
                discount: 0,
                discountCode: '',
              }))
            }}
            lockClose={showPaymentModal}
            onConfirm={confirmBooking}
            onLoginTrigger={() => {
              const currentPath =
                typeof window !== 'undefined'
                  ? window.location.pathname + window.location.search
                  : '/'
              savePendingBookingDraft({
                bookingData,
                serviceBookingStep,
                teamBookingStep,
                showServiceBooking: false,
                showTeamBooking: true,
                userId: user?.id || null,
                returnPath: currentPath,
              })
              try {
                sessionStorage.setItem('auth_redirect_return_path', currentPath)
              } catch (_) {}
              setShowAuth(true)
              setAuthMode('login')
            }}
            onFavoriteAppointment={handleFavoriteAppointment}
          />
        </Suspense>
      )}

      {showServiceBooking && !isAuthRoute && (
        <Suspense fallback={<ModalLoadingFallback />}>
          <ServiceBookingModal
            booking={bookingData}
            setBooking={setBookingData}
            step={serviceBookingStep}
            setStep={setServiceBookingStep}
            specialists={specialists}
            categories={categories}
            bookings={allBookingsForConflicts}
            businessHours={
              selectedSalon?.business_hours ||
              salon?.businessHours ||
              salon?.business_hours ||
              null
            }
            salonId={selectedSalon?.id || salon?.id || getSelectedSalonId()}
            onOpenSplitPlanner={props.onOpenSplitPlanner}
            onClose={() => {
              if (showPaymentModal) return
              const reopenCart = Boolean(bookingData?.returnToPersistentCart)
              // Keep professional picks for this package so Book again restores them.
              if (bookingData?.deal?.id && !bookingData?.deal?.isDurationSplit) {
                savePackageProfessionalDraft(
                  bookingData.deal.id,
                  bookingData.services,
                  user?.id || null,
                )
              }
              setShowServiceBooking(false)
              setServiceBookingStep(1)
              clearPendingBookingDraft()
              setRescheduleGroupBookingId(null)
              setPendingPackageReschedule(null)
              try {
                sessionStorage.removeItem('dealBookingReturnPath')
                sessionStorage.removeItem('pendingBookOffer')
              } catch (_) {
                // no-op
              }
              setBookingData((prev) => ({
                ...prev,
                deal: null,
                discount: 0,
                discountCode: '',
                daySelections: [],
                packageReschedule: null,
                visitReschedule: null,
                schedulingModeLocked: false,
                rescheduleGroupAppointments: null,
                editingCartItemId: null,
                cartEditFocus: null,
                cartEditSingleService: false,
                cartEditFocusServiceId: null,
                cartEditFocusDayNumber: null,
                cartEditFocusServiceIndex: null,
                cartEditPackageReselect: false,
                returnToPersistentCart: false,
                schedulingMode: canUsePerServiceScheduling(null, prev.services)
                  ? prev.schedulingMode || 'continuous'
                  : 'continuous',
                serviceTimeSelections: canUsePerServiceScheduling(null, prev.services)
                  ? prev.serviceTimeSelections || {}
                  : {},
              }))
              if (reopenCart) {
                try {
                  window.dispatchEvent(new CustomEvent('openPersistentCart'))
                } catch {
                  /* no-op */
                }
              }
            }}
            lockClose={showPaymentModal}
            onConfirm={confirmBooking}
            onLoginTrigger={() => {
              const currentPath =
                typeof window !== 'undefined'
                  ? window.location.pathname + window.location.search
                  : '/'
              savePendingBookingDraft({
                bookingData,
                serviceBookingStep,
                teamBookingStep,
                showServiceBooking: true,
                showTeamBooking: false,
                userId: user?.id || null,
                returnPath: currentPath,
              })
              try {
                sessionStorage.setItem('auth_redirect_return_path', currentPath)
              } catch (_) {}
              setShowAuth(true)
              setAuthMode('login')
            }}
            onFavoriteAppointment={handleFavoriteAppointment}
          />
        </Suspense>
      )}

      <Suspense fallback={null}>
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
              : alert.onCancel ||
                (() => setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null, loading: false }))
          }
        />
      </Suspense>

      <Suspense fallback={null}>
        <PaymentModal
          show={showPaymentModal}
          onClose={() => {
            // Only release when the user abandons checkout. Success clears pending
            // before closing; do not cancel a hold that confirmPaymentHold is converting.
            const hold = pendingAppointmentData?.paymentHold
            setShowPaymentModal(false)
            setPendingAppointmentData(null)
            setRescheduleFeeContext(null)
            setRescheduleAfterFeeBooking(null)
            setPendingPackageReschedule(null)
            setPaymentMode('booking')
            if (hold) {
              releasePaymentHold(hold)
            }
          }}
          onSuccess={
            paymentMode === 'outstanding_fees'
              ? handleOutstandingFeesPaymentSuccess
              : paymentMode === 'reschedule_fee'
                ? handleRescheduleFeePaymentSuccess
                : handlePaymentSuccess
          }
          bookingData={bookingData}
          appointmentData={pendingAppointmentData}
          mode={paymentMode}
          feeContext={rescheduleFeeContext}
        />
      </Suspense>

      {/* Multi-Category Booking Summary Floating Button */}
      {showMultiCategoryBooking && multiCategoryBooking.length > 0 && !showCategoryPage && (
        <div className="fixed bottom-4 right-4 left-4 sm:left-auto sm:bottom-6 sm:right-6 z-40">
          <div className="bg-white rounded-xl shadow-2xl border border-gray-200 p-4 w-full sm:w-auto sm:min-w-[300px] sm:max-w-sm">
            <div className="flex justify-between items-center mb-3">
              <h3 className="font-bold text-lg text-gray-900">Booking Summary</h3>
              <button
                onClick={() => {
                  setShowMultiCategoryBooking(false)
                  setMultiCategoryBooking([])
                }}
                className="text-gray-400 hover:text-gray-600"
              >
                <i className="fas fa-times"></i>
              </button>
            </div>

            <div className="space-y-2 mb-4 max-h-48 overflow-y-auto">
              {multiCategoryBooking.map((item, index) => (
                <div key={index} className="bg-gray-50 rounded-lg p-3 text-sm">
                  <p className="font-semibold text-gray-900 mb-1">{item.category.name}</p>
                  <p className="text-gray-600">
                    {item.services.length} service{item.services.length !== 1 ? 's' : ''} • {item.services[0]?.professional?.name || 'Any Specialist'}
                  </p>
                </div>
              ))}
            </div>

            <div className="flex gap-2">
              <button
                onClick={() => {
                  setShowCategoryPage(true)
                }}
                className="flex-1 px-4 py-2 border border-primary text-primary rounded-lg hover:bg-primary/10 transition text-sm font-semibold"
              >
                Add More
              </button>
              <button
                onClick={() => {
                  const allServices = multiCategoryBooking.flatMap((item) =>
                    item.services.map((service) => ({
                      ...service,
                      categoryName: item.category.name,
                    }))
                  )

                  const professionals = [
                    ...new Set(
                      multiCategoryBooking.flatMap((item) => item.services.map((s) => s.professional?.id).filter(Boolean))
                    ),
                  ]

                  const selectedProfessional =
                    professionals.length === 1
                      ? specialists.find((s) => s.id === professionals[0]) || { id: 'any', name: 'Any Specialist' }
                      : { id: 'any', name: 'Any Specialist' }

                  setShowMultiCategoryBooking(false)
                  setMultiCategoryBooking([])
                  openServiceBookingWithServices({
                    services: allServices,
                    specialist: selectedProfessional,
                    startStep: 2,
                  })
                }}
                className="flex-1 brand-btn px-4 py-2 rounded-lg shadow-sm transition text-sm font-semibold"
              >
                Proceed
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Favorite Modals */}
      <FavoriteServiceModal
        isOpen={showFavoriteServiceModal}
        onClose={() => {
          setShowFavoriteServiceModal(false)
          setPendingFavoriteService(null)
        }}
        service={pendingFavoriteService}
        specialists={specialists}
        categories={categories}
        onConfirm={handleFavoriteServiceConfirm}
      />

      <FavoriteProfessionalModal
        isOpen={showFavoriteProfessionalModal}
        onClose={() => {
          setShowFavoriteProfessionalModal(false)
          setPendingFavoriteProfessional(null)
        }}
        professional={pendingFavoriteProfessional}
        services={services}
        categories={categories}
        onConfirm={handleFavoriteProfessionalConfirm}
      />
    </>
  )
}
