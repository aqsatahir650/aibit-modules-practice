import React, { Suspense, lazy } from 'react'

const BookingModal = lazy(() => import('../BookingModal'))

export default function RescheduleModalGate({
  showRescheduleModal,
  selectedBooking,
  rescheduleBookingData,
  setRescheduleBookingData,
  rescheduleStep,
  setRescheduleStep,
  specialists,
  categories,
  allBookings,
  onClose,
  handleRescheduleSubmit,
}) {
  if (!showRescheduleModal || !selectedBooking) return null
  return (
    <Suspense fallback={<div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50"><div className="text-white">Loading...</div></div>}>
      <BookingModal
        booking={rescheduleBookingData}
        setBooking={setRescheduleBookingData}
        step={rescheduleStep}
        setStep={setRescheduleStep}
        specialists={specialists}
        categories={categories}
        bookings={allBookings}
        onClose={onClose}
        onConfirm={() => {}}
        onReschedule={handleRescheduleSubmit}
        rescheduleMode={true}
        originalAppointment={selectedBooking}
      />
    </Suspense>
  )
}
