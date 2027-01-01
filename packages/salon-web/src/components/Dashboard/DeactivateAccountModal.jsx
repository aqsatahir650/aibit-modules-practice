import React from 'react'

const DeactivateAccountModal = ({
  showDeactivateModal,
  setShowDeactivateModal,
  deactivatePassword,
  setDeactivatePassword,
  deactivatePasswordError,
  setDeactivatePasswordError,
  verifyingDeactivatePassword,
  handleDeactivatePasswordSubmit
}) => {
  if (!showDeactivateModal) return null

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-xl max-w-md w-full p-6 sm:p-8" onClick={(e) => e.stopPropagation()}>
        <div className="flex justify-between items-start mb-6">
          <div className="flex-1">
            <h2 className="text-2xl font-bold text-gray-900 mb-2">Confirm Password</h2>
            <p className="text-sm text-gray-600">
              Enter your account password to confirm account deletion.
            </p>
          </div>
          <button
            onClick={() => {
              if (!verifyingDeactivatePassword) {
                setShowDeactivateModal(false)
              }
            }}
            className="text-gray-500 hover:text-gray-700 ml-4"
            disabled={verifyingDeactivatePassword}
          >
            <i className="fas fa-times text-xl"></i>
          </button>
        </div>

        {deactivatePasswordError && (
          <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg">
            <p className="text-red-600 text-sm">{deactivatePasswordError}</p>
          </div>
        )}

        <div className="mb-6">
          <label className="block text-sm font-medium text-gray-700 mb-2">
            Password
          </label>
          <input
            type="password"
            value={deactivatePassword}
            onChange={(e) => {
              setDeactivatePassword(e.target.value)
              if (deactivatePasswordError) setDeactivatePasswordError('')
            }}
            placeholder="Enter your password"
            disabled={verifyingDeactivatePassword}
            className={`w-full px-4 py-3 border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent ${
              deactivatePasswordError ? 'border-red-500' : 'border-gray-300'
            } disabled:opacity-50 disabled:cursor-not-allowed`}
            onKeyPress={(e) => {
              if (e.key === 'Enter' && !verifyingDeactivatePassword) {
                handleDeactivatePasswordSubmit()
              }
            }}
          />
        </div>

        <div className="flex gap-3">
          <button
            onClick={() => {
              if (!verifyingDeactivatePassword) {
                setShowDeactivateModal(false)
              }
            }}
            disabled={verifyingDeactivatePassword}
            className="flex-1 bg-gray-100 text-gray-700 py-3 rounded-lg hover:bg-gray-200 transition font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Cancel
          </button>
          <button
            onClick={handleDeactivatePasswordSubmit}
            disabled={verifyingDeactivatePassword}
            className="flex-1 bg-red-600 text-white py-3 rounded-lg hover:bg-red-700 transition font-semibold disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            {verifyingDeactivatePassword ? (
              <>
                <i className="fas fa-spinner fa-spin"></i>
                <span>Verifying...</span>
              </>
            ) : (
              'Confirm'
            )}
          </button>
        </div>
      </div>
    </div>
  )
}

export default DeactivateAccountModal
