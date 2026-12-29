import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(__dirname, '..')

const hookOnly = process.argv.includes('--hook-only')
const sourceArg = process.argv.find((a) => a.endsWith('.jsx'))
const sourceRel = sourceArg || 'src/components/navigation/NavigationWrapper.restored.jsx'
const lines = fs.readFileSync(path.join(root, sourceRel), 'utf8').split(/\r?\n/)

const propsStart = lines.findIndex((l) => l.startsWith('const NavigationWrapper'))
const propsEnd = lines.findIndex((l, i) => i > propsStart && l === '}) => {')
const bodyStart = propsEnd + 1
const sidebarStart = lines.findIndex((l) => l.trim().startsWith('const sidebarProps'))
const returnIdx = lines.findIndex(
  (l, i) => i > sidebarStart && l.trim() === 'return (' && lines[i + 1]?.includes('<>'),
)

const propsBlock = lines.slice(propsStart + 1, propsEnd).join('\n')
const hookInner = lines.slice(bodyStart, sidebarStart).join('\n')
const sidebarBlock = lines.slice(sidebarStart, returnIdx).join('\n')

const importLines = lines
  .slice(0, propsStart)
  .filter((l) => !(l.startsWith('const ') && l.includes('lazy(() =>')))
  .filter((l) => !l.includes("import Navigation from '../Navigation'"))
  .filter((l) => !l.includes('useNavigationNotifications'))
  .join('\n')
  .replace(
    "import React, { useState, useEffect, useCallback, useRef, Suspense, lazy } from 'react'",
    "import React, { useState, useEffect, useCallback, useRef } from 'react'",
  )
  .replace(/import \{ useLocation, useNavigate \} from 'react-router-dom'\r?\n/, '')

const hookImports = importLines
  .replace(/\.\.\/\.\.\/hooks\//g, '../../../hooks/')
  .replace(/\.\.\/\.\.\/contexts\//g, '../../../contexts/')
  .replace(/\.\.\/\.\.\/utils\//g, '../../../utils/')
  .replace(/\.\.\/\.\.\/services\//g, '../../../services/')
  .replace(/\.\.\/Dashboard\//g, '../../Dashboard/')
  .replace(/\.\.\/Favorite/g, '../../Favorite')

const hookBody = `${hookInner}

${sidebarBlock}`
  .replace(/import\('\.\.\/\.\.\/services\//g, "import('../../../services/")
  .replace(/import\('\.\.\/\.\.\/utils\//g, "import('../../../utils/")

const hookFile = `${hookImports}
import { useNavigationNotifications } from './useNavigationNotifications'

export function useNavigationWrapper(props) {
  const {
${propsBlock}
  } = props

${hookBody}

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

const thinNav = `import React from 'react'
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

const write = (p, c) => {
  const full = path.join(root, p)
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, c, 'utf8')
}

write('src/components/navigation/hooks/useNavigationWrapper.js', hookFile)
write('src/components/navigation/NavigationAlertOverlay.jsx', alertOverlay)
write('src/components/navigation/RescheduleModalGate.jsx', rescheduleGate)
write('src/components/navigation/hooks/useNavigationWrapper.js', hookFile)
if (!hookOnly) {
  write('src/components/navigation/NavigationAlertOverlay.jsx', alertOverlay)
  write('src/components/navigation/RescheduleModalGate.jsx', rescheduleGate)
  write('src/components/navigation/NavigationWrapper.jsx', thinNav)
}

const lc = (p) => fs.readFileSync(path.join(root, p), 'utf8').split(/\r?\n/).length
console.log({
  NavigationWrapper: lc('src/components/navigation/NavigationWrapper.jsx'),
  useNavigationWrapper: lc('src/components/navigation/hooks/useNavigationWrapper.js'),
  NavigationAlertOverlay: lc('src/components/navigation/NavigationAlertOverlay.jsx'),
  RescheduleModalGate: lc('src/components/navigation/RescheduleModalGate.jsx'),
})
