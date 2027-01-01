import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(__dirname, '..')

function readLines(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8').split(/\r?\n/)
}

function write(rel, content) {
  const full = path.join(root, rel)
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, content, 'utf8')
}

function lc(s) {
  return s.split(/\r?\n/).length
}

function splitBookingsTab() {
  const lines = readLines('src/components/Dashboard/BookingsTab.jsx')
  const details = lines.slice(0, 344).join('\n')
  write(
    'src/components/Dashboard/AppointmentDetailsPanel.jsx',
    details.replace(
      'const AppointmentDetailsPanel =',
      'export default function AppointmentDetailsPanel',
    ) + '\n',
  )

  const cardInner = lines.slice(536, 1058).join('\n')
  const cardFile = `import React from 'react'
import { formatPriceFromUSD } from '../../utils/currencyUtils'
import { getPaymentStatusBadgeClass, isOfferDealBooking } from './dashboardUtils'
import AppointmentDetailsPanel from './AppointmentDetailsPanel'

export default function BookingListCard({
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
}) {
${cardInner}
}
`
  write('src/components/Dashboard/BookingListCard.jsx', cardFile)

  const filtersInner = lines.slice(1067, 1132).join('\n')
  write(
    'src/components/Dashboard/BookingsTabFilters.jsx',
    `import React from 'react'

export default function BookingsTabFilters({
  bookingFilter,
  setBookingFilter,
  upcomingCount,
  completedCount,
  cancelledCount,
  missedCount,
}) {
  return (
${filtersInner.replace(/^      /gm, '    ')}
  )
}
`,
  )

  const dealInner = lines.slice(1162, 1580).join('\n')
  write(
    'src/components/Dashboard/DealPackageCard.jsx',
    `import React from 'react'
import { formatPriceFromUSD } from '../../utils/currencyUtils'
import {
  getDealProfessionalsForReview,
  getDealReviewKey,
  findDealSiblingBookings,
  areAllPackageVisitsCompleted,
} from './dashboardUtils'
import BookingListCard from './BookingListCard'

export default function DealPackageCard({
  item,
  bookingFilter,
  filterBorderClass,
  currency,
  formatDateForDisplay,
  formatTimeForDisplay,
  isDealExpanded,
  toggleDealExpand,
  canCancelAppointment,
  canRescheduleAppointment,
  getRescheduleBlockReason,
  handleCancelAppointment,
  handleReschedule,
  checkingRescheduleFee,
  setCheckingRescheduleFee,
  onCloseSidebar,
  isAppointmentExpired,
  cancellingBookingId,
  showReviewForBooking,
  reviewData,
  activeReviewTab,
  setActiveReviewProfessional,
  handleReviewRating,
  handleReviewComment,
  handleSubmitReview,
  submittingReviewBookingId,
  toggleReview,
  appointments,
  allBookings,
  getDealProfessionalsForReviewProp,
  getDealReviewKeyProp,
  cardProps,
}) {
${dealInner.replace(/^            if \(item\.kind === 'deal'\) \{\s*$/, '').replace(/^            \}$/m, '').trim()}
}
`,
  )

  const setup = lines.slice(344, 534).join('\n')
  const emptyState = lines.slice(1136, 1158).join('\n')
  const listMapTail = `          {displayItems.map((item) => {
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
            return (
              <BookingListCard
                {...cardProps}
                booking={item.booking}
                cardTitle="Appointment"
              />
            )
          })}`

  const tabFile = `import React, { useState, useEffect, useRef, useMemo } from 'react'
import { groupBookingsForDisplay } from './dashboardUtils'
import BookingsTabFilters from './BookingsTabFilters'
import BookingListCard from './BookingListCard'
import DealPackageCard from './DealPackageCard'

${setup}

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
${emptyState}
      ) : (
        <div className="space-y-3 px-4">
${listMapTail}
        </div>
      )}
    </div>
  )
}

export default BookingsTab
`
  write('src/components/Dashboard/BookingsTab.jsx', tabFile)

  return {
    tab: lc(tabFile),
    card: lc(cardFile),
    deal: lc(fs.readFileSync(path.join(root, 'src/components/Dashboard/DealPackageCard.jsx'), 'utf8')),
    filters: lc(fs.readFileSync(path.join(root, 'src/components/Dashboard/BookingsTabFilters.jsx'), 'utf8')),
    details: lc(fs.readFileSync(path.join(root, 'src/components/Dashboard/AppointmentDetailsPanel.jsx'), 'utf8')),
  }
}

function fixNavImports(block) {
  return block
    .replace(/\.\.\/\.\.\/hooks\//g, '../../hooks/')
    .replace(/\.\.\/\.\.\/contexts\//g, '../../contexts/')
    .replace(/\.\.\/\.\.\/utils\//g, '../../utils/')
    .replace(/\.\.\/\.\.\/services\//g, '../../services/')
    .replace(/\.\.\/Dashboard\//g, '../Dashboard/')
    .replace(/\.\.\/Favorite/g, '../Favorite')
}

function splitNavigationWrapper() {
  const lines = readLines('src/components/navigation/NavigationWrapper.jsx')
  const importBlock = lines.slice(0, 75).join('\n')
  const lazyBlock = lines.slice(8, 22).join('\n')

  const componentStart = lines.findIndex((l) => l.startsWith('const NavigationWrapper'))
  const returnIdx = lines.findIndex((l, i) => i > componentStart && l.trim() === 'return (' && lines[i + 1]?.includes('<>'))
  const sidebarStart = lines.findIndex((l) => l.trim().startsWith('const sidebarProps'))
  const sidebarEnd = sidebarStart
  while (sidebarEnd < lines.length && lines[sidebarEnd].trim() !== '}' && !(lines[sidebarEnd].trim() === '}' && lines[sidebarEnd + 1] === '')) {
    // find closing of sidebarProps object - line `  }` before return
  }
  let sidebarClose = sidebarStart
  for (let i = sidebarStart; i < returnIdx; i++) {
    if (lines[i] === '  }' && lines[i + 1] === '') sidebarClose = i
  }

  const hookBody = lines.slice(componentStart + 1, sidebarStart).join('\n')
  const sidebarBody = lines.slice(sidebarStart, sidebarClose + 1).join('\n')
  const returnBlock = lines.slice(returnIdx, lines.length - 2).join('\n')

  write(
    'src/components/navigation/hooks/useNavigationWrapper.js',
    `${importBlock.replace("import React, { useState, useEffect, useCallback, useRef, Suspense, lazy } from 'react'", "import React, { useState, useEffect, useCallback, useRef } from 'react'").replace(lazyBlock + '\n', '').replace(lazyBlock, '')}
import { useNavigationNotifications } from './useNavigationNotifications'

export function useNavigationWrapper(props) {
${hookBody.replace(/^const NavigationWrapper = \(\{[\s\S]*?\}\) => \{\n/, '').replace(/^  /gm, '  ')}
${sidebarBody.replace('const sidebarProps =', '  const sidebarProps =')}

  return {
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
  }
}
`,
  )

  write(
    'src/components/navigation/NavigationAlertOverlay.jsx',
    `import React from 'react'

export default function NavigationAlertOverlay({ alert, setAlert }) {
  if (!alert.show) return null
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[10000] p-4">
      <div className="bg-white rounded-xl max-w-md w-full p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-xl font-bold text-gray-900 mb-2">{alert.title}</h3>
        <p className="text-gray-700 mb-6 whitespace-pre-line">{alert.message}</p>
        <div className="flex gap-3 justify-end">
          {alert.type === 'confirm' && (
            <button
              onClick={alert.onCancel || (() => setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null }))}
              className="px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50 transition font-medium"
            >
              Cancel
            </button>
          )}
          <button
            onClick={alert.onConfirm || (() => setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null }))}
            className={\`px-4 py-2 rounded-lg transition font-medium \${
              alert.type === 'error'
                ? 'bg-red-500 text-white hover:bg-red-600'
                : alert.type === 'warning'
                ? 'bg-yellow-500 text-white hover:bg-yellow-600'
                : alert.type === 'success'
                ? 'bg-green-500 text-white hover:bg-green-600'
                : 'bg-primary text-white hover:bg-primary/90'
            }\`}
          >
            {alert.type === 'confirm' ? 'Confirm' : 'OK'}
          </button>
        </div>
      </div>
    </div>
  )
}
`,
  )

  write(
    'src/components/navigation/RescheduleModalGate.jsx',
    `import React, { Suspense, lazy } from 'react'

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
`,
  )

  const thinNav = `${importBlock.split('\n').filter((l) => !l.includes('lazy(() => import')).join('\n')}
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
    scrollToServices,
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
`

  write('src/components/navigation/NavigationWrapper.jsx', thinNav)

  return { nav: lc(thinNav), hook: lc(fs.readFileSync(path.join(root, 'src/components/navigation/hooks/useNavigationWrapper.js'), 'utf8')) }
}

console.log('BookingsTab', splitBookingsTab())
try {
  console.log('NavigationWrapper', splitNavigationWrapper())
} catch (e) {
  console.error('Navigation split failed', e)
  process.exit(1)
}
