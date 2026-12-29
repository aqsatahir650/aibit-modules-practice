import React from 'react'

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
            className={`px-4 py-2 rounded-lg transition font-medium ${
              alert.type === 'error'
                ? 'bg-red-500 text-white hover:bg-red-600'
                : alert.type === 'warning'
                ? 'bg-yellow-500 text-white hover:bg-yellow-600'
                : alert.type === 'success'
                ? 'bg-green-500 text-white hover:bg-green-600'
                : 'bg-primary text-white hover:bg-primary/90'
            }`}
          >
            {alert.type === 'confirm' ? 'Confirm' : 'OK'}
          </button>
        </div>
      </div>
    </div>
  )
}
