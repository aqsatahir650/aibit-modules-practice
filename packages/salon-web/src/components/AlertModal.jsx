import React from 'react'
import { useBodyScrollLock } from '../hooks/useBodyScrollLock'

const AlertModal = ({
  show,
  type,
  title,
  message,
  onConfirm,
  onCancel,
  confirmText = 'OK',
  cancelText = 'Cancel',
  loading = false,
  loadingText = 'Please wait…',
  zIndex = 'z-[10050]',
}) => {
  useBodyScrollLock(!!show)
  if (!show) return null

  const isConfirm = type === 'confirm'
  const iconClass = type === 'success'
    ? 'fas fa-check-circle text-primary'
    : type === 'error'
    ? 'fas fa-exclamation-circle text-red-600'
    : type === 'warning'
    ? 'fas fa-exclamation-triangle text-amber-600'
    : type === 'confirm'
    ? 'fas fa-question-circle text-primary'
    : 'fas fa-info-circle text-primary'

  const iconBgClass = type === 'success'
    ? 'bg-primary/10'
    : type === 'error'
    ? 'bg-red-100'
    : type === 'warning'
    ? 'bg-amber-100'
    : type === 'confirm'
    ? 'bg-primary/10'
    : 'bg-primary/10'

  return (
    <div
      className={`fixed inset-0 bg-black/50 flex items-center justify-center ${zIndex} p-4`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="alert-modal-title"
    >
      <div className={`relative bg-white rounded-2xl ${React.isValidElement(message) ? 'max-w-lg' : 'max-w-md'} w-full p-6 sm:p-8 text-center shadow-xl border border-gray-100`} onClick={(e) => e.stopPropagation()}>
        {!loading ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              if (typeof onCancel === 'function') onCancel()
            }}
            className="absolute top-3 right-3 sm:top-4 sm:right-4 w-9 h-9 rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition flex items-center justify-center"
            aria-label="Close"
          >
            <i className="fas fa-times text-sm" aria-hidden="true" />
          </button>
        ) : null}
        <div className={`w-16 h-16 sm:w-20 sm:h-20 ${loading ? 'bg-primary/10' : iconBgClass} rounded-full flex items-center justify-center mx-auto mb-4 sm:mb-6`}>
          {loading ? (
            <i className="fas fa-spinner fa-spin text-3xl sm:text-4xl text-primary brand-loader" aria-hidden="true" />
          ) : (
            <i className={`${iconClass} text-3xl sm:text-4xl`} aria-hidden="true" />
          )}
        </div>
        <h2 id="alert-modal-title" className="text-xl sm:text-2xl font-bold text-gray-900 mb-3 sm:mb-4">
          {title}
        </h2>
        {typeof message === 'string' ? (
          <p className="text-base sm:text-lg text-gray-600 mb-6 sm:mb-8 whitespace-pre-line">
            {message}
          </p>
        ) : (
          <div className="text-base sm:text-lg text-gray-600 mb-6 sm:mb-8">
            {message}
          </div>
        )}
        {loading ? (
          <p className="text-sm font-medium text-primary" role="status" aria-live="polite">
            {loadingText}
          </p>
        ) : (
          <div className={`flex gap-3 ${isConfirm ? 'justify-center items-center' : ''}`}>
            {isConfirm && onCancel && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  if (onCancel) onCancel()
                }}
                className="whitespace-nowrap flex-initial py-3 px-4 sm:px-5 rounded-xl transition-all duration-200 font-semibold cursor-pointer inline-flex items-center justify-center text-center bg-gray-100 hover:bg-gray-200 active:bg-gray-300 text-gray-700 hover:text-gray-900 border border-gray-300 hover:border-gray-400 shadow-sm hover:shadow active:scale-[0.98] text-sm sm:text-base"
              >
                {cancelText}
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                if (onConfirm) onConfirm()
              }}
              className={`flex-1 whitespace-nowrap py-3 px-4 sm:px-6 rounded-xl transition-all duration-200 font-semibold cursor-pointer inline-flex items-center justify-center text-center gap-2 shadow-md hover:shadow-lg active:scale-[0.98] text-sm sm:text-base ${
                type === 'error'
                  ? 'bg-red-600 text-white hover:bg-red-700'
                  : 'brand-btn hover:opacity-90'
              }`}
            >
              {confirmText}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

export default AlertModal
