import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const root = path.dirname(fileURLToPath(import.meta.url)) + '/..'
const sourcePath = fs.existsSync(path.join(root, 'src/components/navigation/NavigationWrapper.restored.jsx'))
  ? path.join(root, 'src/components/navigation/NavigationWrapper.restored.jsx')
  : path.join(root, 'src/components/navigation/NavigationWrapper.jsx')

const lines = fs.readFileSync(sourcePath, 'utf8').split(/\r?\n/)

const componentIdx = lines.findIndex((l) => l.startsWith('const NavigationWrapper'))
const returnIdx = lines.findIndex(
  (l, i) => i > componentIdx && l.trim() === 'return (' && lines[i + 1]?.trim().startsWith('<>'),
)
const sidebarIdx = lines.findIndex((l, i) => i > componentIdx && l.trim().startsWith('const sidebarProps'))

const importEnd = componentIdx
const lazyEnd = lines.findIndex((l, i) => i > 0 && i < importEnd && l.startsWith('import {'))
const imports = [
  ...lines.slice(0, 7),
  ...lines.slice(lazyEnd, importEnd).filter((l) => !l.includes('lazy(() => import')),
].join('\n')

const propsStart = componentIdx + 1
const propsEnd = lines.findIndex((l, i) => i > propsStart && l.trim() === '}) => {')
const propsLines = lines.slice(propsStart, propsEnd).join('\n')
const body = lines.slice(propsEnd + 1, returnIdx).join('\n')

function fixHookImports(text) {
  return text
    .replace(/\.\.\/\.\.\/hooks\//g, '../../../hooks/')
    .replace(/\.\.\/\.\.\/contexts\//g, '../../../contexts/')
    .replace(/\.\.\/\.\.\/utils\//g, '../../../utils/')
    .replace(/\.\.\/\.\.\/services\//g, '../../../services/')
    .replace(/from '\.\.\/Dashboard\//g, "from '../../Dashboard/")
    .replace(/from '\.\.\/Favorite/g, "from '../Favorite")
}

const hook = `${fixHookImports(imports)}
import { useNavigationNotifications } from './useNavigationNotifications'

export function useNavigationWrapper({
${propsLines}
}) {
${body}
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
`

fs.mkdirSync(path.join(root, 'src/components/navigation/hooks'), { recursive: true })
fs.writeFileSync(path.join(root, 'src/components/navigation/hooks/useNavigationWrapper.js'), hook)

const thin = `import React from 'react'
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
`

const alertOverlay = `import React from 'react'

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
`

const rescheduleGate = `import React, { Suspense, lazy } from 'react'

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
`

fs.writeFileSync(path.join(root, 'src/components/navigation/NavigationAlertOverlay.jsx'), alertOverlay)
fs.writeFileSync(path.join(root, 'src/components/navigation/RescheduleModalGate.jsx'), rescheduleGate)
fs.writeFileSync(path.join(root, 'src/components/navigation/NavigationWrapper.jsx'), thin)

console.log({
  hook: hook.split(/\n/).length,
  nav: thin.split(/\n/).length,
  alert: alertOverlay.split(/\n/).length,
  reschedule: rescheduleGate.split(/\n/).length,
})
