import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(__dirname, '..')

function writeFile(relPath, content) {
  const full = path.join(root, relPath)
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, content, 'utf8')
  return full
}

function lineCount(content) {
  return content.split(/\r?\n/).length
}

function fixHookImports(importBlock) {
  return importBlock
    .replace("import React, { useState, useEffect, useRef } from 'react'", "import { useState, useEffect, useRef } from 'react'")
    .replace("import AlertModal from './AlertModal'\r\n", '')
    .replace("import AlertModal from './AlertModal'\n", '')
    .replace("import Step1Specialists from './booking/Step1Specialists'\r\n", '')
    .replace("import Step1Specialists from './booking/Step1Specialists'\n", '')
    .replace("import Step2DateTime from './booking/Step2DateTime'\r\n", '')
    .replace("import Step2DateTime from './booking/Step2DateTime'\n", '')
    .replace("import Step3Review from './booking/Step3Review'\r\n", '')
    .replace("import Step3Review from './booking/Step3Review'\n", '')
    .replace(/\.\.\/hooks\//g, '../../../hooks/')
    .replace(/\.\.\/contexts\//g, '../../../contexts/')
    .replace(/\.\.\/utils\//g, '../../../utils/')
    .replace(/\.\.\/services\//g, '../../../services/')
    .replace("from './Calendar'", "from '../../Calendar'")
    .replace("from './TimeSlotsSkeleton'", "from '../../TimeSlotsSkeleton'")
    .replace("from './Dashboard/", "from '../../Dashboard/")
    .replace("from './booking/", "from '../../booking/")
}

function splitServiceBookingModal() {
  const srcPath = path.join(root, 'src/components/ServiceBookingModal.restored.jsx')
  const raw = fs.readFileSync(srcPath, 'utf8')
  const lines = raw.split(/\r?\n/)

  const importEnd = lines.findIndex((l) => l.startsWith('const ServiceBookingModal'))
  const importBlock = lines.slice(0, importEnd).join('\n')
  const propsStart = importEnd + 1
  const propsEnd = lines.findIndex((l, i) => i >= propsStart && l.trim() === '}) => {')
  const propsSignature = lines.slice(propsStart, propsEnd).join('\n')

  const returnLineIdx = lines.findIndex(
    (l, i) =>
      i > propsEnd &&
      l === '  return (' &&
      lines[i + 1]?.includes('fixed inset-0 bg-black/50'),
  )
  if (returnLineIdx < 0) throw new Error('ServiceBookingModal: main return not found')

  const bodyLines = lines.slice(propsEnd + 1, returnLineIdx)
  const exportIdx = lines.findIndex((l, i) => i > returnLineIdx && l.startsWith('export default'))
  const viewLines = lines.slice(returnLineIdx, exportIdx >= 0 ? exportIdx : lines.length - 2)

  const hookImports = fixHookImports(importBlock)

  const hookReturnKeys = `
    alert,
    dismissAlert,
    bookingSteps,
    perServiceAllowed,
    isPerServiceMode,
    activeServiceScheduleKey,
    setActiveServiceScheduleKey,
    activeSchedulingDay,
    setActiveSchedulingDay,
    selectedTimePeriod,
    setSelectedTimePeriod,
    groupedTimeSlots,
    loadingSlots,
    canUseBooking,
    assignedProfessional,
    serviceAssignments,
    loadingAssignment,
    isConfirming,
    setIsConfirming,
    isFavorited,
    setIsFavorited,
    favoriting,
    setFavoriting,
    professionalPickerIndex,
    setProfessionalPickerIndex,
    applyDurationSplitForDate,
    collapseDurationSplitToSingleDay,
    applyMultiDayDateSelection,
    checkBookingConflict,
    hasPerServiceConflict,
    getProfessionalsForService,
    getServiceProfessional,
    selectProfessionalForService,
    handleNext,
    canProceed,
    canConfirmBooking,
    hasCompleteSchedule,
    liveBookingService,
    getServiceReviewSchedule,
    calculateSubtotal,
    calculateTax,
    calculateTotal,
    calculateTotalDuration,
    formatPriceDisplay,
    applyDiscount,
    SCHEDULING_MODE_CONTINUOUS,
    SCHEDULING_MODE_PER_SERVICE,
    serviceScheduleKey,
    serviceDayNumber,
    normalizeTimeSelection,
    parseServiceScheduleDuration,
    resolveBookingProfessionalName,
    resolveBookingProfessionalId,
    serviceWantsAnyProfessional,
    toIsoDateKey,
    getTodayIso,
    getDealSequenceMinDate,
    getDealSequenceMaxDate,
    evaluateDurationOverflow,
    sumServicesDurationMinutes,
    getRepresentativeOpenMinutes,
    formatDurationHoursLabel,
    getOfferBookingWindow,
    areAllServicesTimed,
    earliestSelectionStart,
    addMinutesHHMM,
    validatePerServiceSelections,
    clearInvalidLaterDealDays,
    getAllowedPaymentMethodsForOffer,
    setAlert,
  `

  const hookContent = `${hookImports}
export function useServiceBookingModal({
${propsSignature}
}) {
${bodyLines.join('\n')}
  return {${hookReturnKeys}
  }
}
`

  const viewDestructuring = `  const {
${hookReturnKeys}
  } = vm
`

  const viewContent = `import React from 'react'
import AlertModal from '../AlertModal'
import Step1Specialists from '../booking/Step1Specialists'
import Step2DateTime from '../booking/Step2DateTime'
import Step3Review from '../booking/Step3Review'

export default function ServiceBookingModalView({
  booking,
  setBooking,
  step,
  setStep,
  specialists,
  categories,
  onClose,
  onConfirm,
  onFavoriteAppointment,
  onLoginTrigger,
  lockClose,
  businessHours,
  vm,
}) {
${viewDestructuring}
${viewLines.join('\n')}
}
`

  const indexContent = `import React from 'react'
import { useServiceBookingModal } from './hooks/useServiceBookingModal'
import ServiceBookingModalView from './ServiceBookingModalView'

const ServiceBookingModal = (props) => {
  const vm = useServiceBookingModal(props)
  return <ServiceBookingModalView {...props} vm={vm} />
}

export default ServiceBookingModal
`

  writeFile('src/components/ServiceBookingModal/hooks/useServiceBookingModal.js', hookContent)
  writeFile('src/components/ServiceBookingModal/ServiceBookingModalView.jsx', viewContent)
  writeFile('src/components/ServiceBookingModal/index.jsx', indexContent)
  writeFile('src/components/ServiceBookingModal.jsx', `export { default } from './ServiceBookingModal/index.jsx'\n`)

  return {
    hook: lineCount(hookContent),
    view: lineCount(viewContent),
    index: lineCount(indexContent),
    entry: 1,
  }
}

function splitBookingsTab() {
  const srcPath = path.join(root, 'src/components/Dashboard/BookingsTab.jsx')
  const raw = fs.readFileSync(srcPath, 'utf8')
  const lines = raw.split(/\r?\n/)

  const mainIdx = lines.findIndex((l) => l.startsWith('const BookingsTab'))
  const detailsBlock = lines.slice(0, mainIdx).join('\n')

  const returnIdx = lines.findIndex(
    (l, i) => i > mainIdx && l.trim() === 'return (' && lines[i + 2]?.includes('Appointments'),
  )
  const renderCardStart = lines.findIndex((l) => l.includes('const renderBookingCard'))
  const renderCardEnd = lines.findIndex((l, i) => i > renderCardStart && l === '  }' && lines[i + 1] === '')

  const componentSetup = lines.slice(mainIdx, renderCardStart).join('\n')
  const renderCardFn = lines.slice(renderCardStart, renderCardEnd + 1).join('\n')
  const betweenCardAndReturn = lines.slice(renderCardEnd + 1, returnIdx).join('\n')
  const returnBlock = lines.slice(returnIdx, lines.length - 2).join('\n')

  const detailsContent = `${detailsBlock}
export {
  AppointmentDetailsPanel,
}
`

  const cardParams = `{
  booking,
  cardTitle = 'Appointment',
  nested = false,
  inDeal = false,
  calculateBookingTotal,
  calculateBookingDuration,
  formatDateForDisplay,
  formatTimeForDisplay,
  showReviewForBooking,
  collapsedBookings,
  getPaymentStatus,
  bookingFilter,
  canCancelAppointment,
  canRescheduleAppointment,
  getRescheduleBlockReason,
  handleCancelAppointment,
  handleReschedule,
  checkingRescheduleFee,
  setCheckingRescheduleFee,
  onCloseSidebar,
  isAppointmentExpired,
  handleBookAgain,
  onBookNow,
  toggleBookingCollapse,
  toggleReview,
  handleReviewRating,
  handleReviewComment,
  handleSubmitReview,
  reviewData,
  activeReviewTab,
  setActiveReviewProfessional,
  submittingReviewBookingId,
  cancellingBookingId,
  currency,
  appointments,
  allBookings,
  getBookingProfessionalsForReview,
  getDealProfessionalsForReviewProp,
  getDealReviewKeyProp,
  parseServiceDuration,
  calculateServiceTimeRange,
  expandedDetails,
  toggleDetails,
  filterBorderClass,
}`

  const bookingCardContent = `import React from 'react'
import { formatPriceFromUSD } from '../../utils/currencyUtils'
import { getPaymentStatusBadgeClass, isOfferDealBooking } from '../dashboardUtils'
import { AppointmentDetailsPanel } from './AppointmentDetailsPanel'

export default function BookingListCard(${cardParams}) {
${renderCardFn
    .replace('const renderBookingCard = (booking, { cardTitle = \'Appointment\', nested = false, inDeal = false } = {}) => {', '')
    .trim()
    .replace(/^\{/, '')
}
`

  // Fix bookingCardContent - the replace logic is wrong. renderCardFn is the full function body.
  // Better: take inner body only
  const innerCard = lines.slice(renderCardStart + 1, renderCardEnd).join('\n')

  const bookingCardFixed = `import React from 'react'
import { formatPriceFromUSD } from '../../utils/currencyUtils'
import { getPaymentStatusBadgeClass, isOfferDealBooking } from '../dashboardUtils'
import { AppointmentDetailsPanel } from './AppointmentDetailsPanel'

export default function BookingListCard(${cardParams}) {
${innerCard}
}
`

  const mainReturn = returnBlock
    .replace(
      /return renderBookingCard\(item\.booking, \{ cardTitle: 'Appointment' \}\)/g,
      "return <BookingListCard {...cardProps} booking={item.booking} cardTitle='Appointment' />",
    )
    .replace(
      /renderBookingCard\(day, \{\s*cardTitle: `Day \$\{day\.day_number\} of \$\{item\.totalDays\}`,\s*nested: true,\s*inDeal: true,\s*\}\)/g,
      '<BookingListCard {...cardProps} booking={day} cardTitle={`Day ${day.day_number} of ${item.totalDays}`} nested inDeal />',
    )

  const tabContent = `import React, { useState, useEffect, useRef, useMemo } from 'react'
import { groupBookingsForDisplay } from './dashboardUtils'
import BookingListCard from './BookingListCard'
import BookingsTabFilters from './BookingsTabFilters'
import DealPackageCard from './DealPackageCard'

${componentSetup.replace('const BookingsTab = (', 'const BookingsTab = (')}

  const cardProps = {
    calculateBookingTotal,
    calculateBookingDuration,
    formatDateForDisplay,
    formatTimeForDisplay,
    showReviewForBooking,
    collapsedBookings,
    getPaymentStatus,
    bookingFilter,
    canCancelAppointment,
    canRescheduleAppointment,
    getRescheduleBlockReason,
    handleCancelAppointment,
    handleReschedule,
    checkingRescheduleFee,
    setCheckingRescheduleFee,
    onCloseSidebar,
    isAppointmentExpired,
    handleBookAgain,
    onBookNow,
    toggleBookingCollapse,
    toggleReview,
    handleReviewRating,
    handleReviewComment,
    handleSubmitReview,
    reviewData,
    activeReviewTab,
    setActiveReviewProfessional,
    submittingReviewBookingId,
    cancellingBookingId,
    currency,
    appointments,
    allBookings,
    getBookingProfessionalsForReview,
    getDealProfessionalsForReviewProp,
    getDealReviewKeyProp,
    parseServiceDuration,
    calculateServiceTimeRange,
    expandedDetails,
    toggleDetails,
    filterBorderClass,
  }

${betweenCardAndReturn}

  return (
    <div className="p-0">
      <div className="mb-4 px-4">
        <h2 className="text-xl sm:text-2xl font-bold text-gray-900">Appointments</h2>
      </div>
      <BookingsTabFilters
        bookingFilter={bookingFilter}
        setBookingFilter={setBookingFilter}
        upcomingCount={upcomingCount}
        completedCount={completedCount}
        cancelledCount={cancelledCount}
        missedCount={missedCount}
      />
      {displayItems.length === 0 ? (
        <div className="text-center py-12">
          <i className="fas fa-calendar-times text-6xl text-gray-300 mb-4"></i>
          <p className="text-gray-600 text-lg mb-4">
            {bookingFilter === 'upcoming'
              ? 'No upcoming bookings yet'
              : bookingFilter === 'completed'
              ? 'No completed bookings yet'
              : bookingFilter === 'cancelled'
              ? 'No cancelled bookings yet'
              : bookingFilter === 'missed'
              ? 'No missed appointments'
              : 'No appointments'}
          </p>
          {bookingFilter === 'upcoming' && (
            <button
              onClick={onBookNow}
              className="bg-secondary text-white px-6 py-3 rounded-lg hover:bg-gray-800 transition font-semibold"
            >
              Book Now
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3 px-4">
          {displayItems.map((item) => {
            if (item.kind === 'deal') {
              return (
                <DealPackageCard
                  key={item.id}
                  item={item}
                  bookingFilter={bookingFilter}
                  filterBorderClass={filterBorderClass}
                  currency={currency}
                  formatDateForDisplay={formatDateForDisplay}
                  formatTimeForDisplay={formatTimeForDisplay}
                  isDealExpanded={isDealExpanded}
                  toggleDealExpand={toggleDealExpand}
                  canCancelAppointment={canCancelAppointment}
                  canRescheduleAppointment={canRescheduleAppointment}
                  getRescheduleBlockReason={getRescheduleBlockReason}
                  handleCancelAppointment={handleCancelAppointment}
                  handleReschedule={handleReschedule}
                  checkingRescheduleFee={checkingRescheduleFee}
                  setCheckingRescheduleFee={setCheckingRescheduleFee}
                  onCloseSidebar={onCloseSidebar}
                  isAppointmentExpired={isAppointmentExpired}
                  cancellingBookingId={cancellingBookingId}
                  showReviewForBooking={showReviewForBooking}
                  reviewData={reviewData}
                  activeReviewTab={activeReviewTab}
                  setActiveReviewProfessional={setActiveReviewProfessional}
                  handleReviewRating={handleReviewRating}
                  handleReviewComment={handleReviewComment}
                  handleSubmitReview={handleSubmitReview}
                  submittingReviewBookingId={submittingReviewBookingId}
                  toggleReview={toggleReview}
                  appointments={appointments}
                  allBookings={allBookings}
                  getDealProfessionalsForReviewProp={getDealProfessionalsForReviewProp}
                  getDealReviewKeyProp={getDealReviewKeyProp}
                  cardProps={cardProps}
                />
              )
            }
            return <BookingListCard {...cardProps} booking={item.booking} cardTitle="Appointment" />
          })}
        </div>
      )}
    </div>
  )
}

export default BookingsTab
`

  // Extract deal block from returnBlock for DealPackageCard
  const dealStart = returnBlock.indexOf("if (item.kind === 'deal')")
  const dealSection = returnBlock.slice(dealStart)

  writeFile('src/components/Dashboard/AppointmentDetailsPanel.jsx', detailsContent.replace('const AppointmentDetailsPanel', 'export const AppointmentDetailsPanel').replace(/^const policyFeeLabel/m, 'const policyFeeLabel').replace(/^export \{\s*AppointmentDetailsPanel,\s*\}/m, ''))
  // details - export panel at end

  writeFile('src/components/Dashboard/AppointmentDetailsPanel.jsx', detailsBlock + '\nexport default AppointmentDetailsPanel\n')
  writeFile('src/components/Dashboard/BookingListCard.jsx', bookingCardFixed)
  writeFile('src/components/Dashboard/BookingsTab.jsx', tabContent)

  return { tab: lineCount(tabContent), card: lineCount(bookingCardFixed) }
}

console.log('ServiceBookingModal', splitServiceBookingModal())
// splitBookingsTab deferred - manual deal extraction
