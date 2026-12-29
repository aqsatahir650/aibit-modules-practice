import React from 'react'
import { getPasswordStrength, MIN_PASSWORD_LENGTH, MAX_PASSWORD_LENGTH } from '../../utils/validation'

/**
 * Reusable Password Strength Indicator
 * Renders an animated strength meter and criteria checklist.
 */
const PasswordStrengthIndicator = ({ password = '' }) => {
  if (!password) return null

  const { score, label, color, textColor } = getPasswordStrength(password)

  const hasMinLength = password.length >= MIN_PASSWORD_LENGTH
  const withinMaxLength = password.length <= MAX_PASSWORD_LENGTH
  const hasLower = /[a-z]/.test(password)
  const hasUpper = /[A-Z]/.test(password)
  const hasNumber = /\d/.test(password)
  const hasSpecial = /[^A-Za-z0-9]/.test(password)

  return (
    <div className="mt-2 space-y-1.5 animate-fade-in text-xs">
      {/* Visual meter bar */}
      <div className="flex items-center gap-1.5">
        <div className="flex-1 h-1.5 bg-gray-200 rounded-full overflow-hidden flex gap-1">
          <div
            className={`h-full flex-1 rounded-full transition-all duration-300 ${
              score >= 1 ? color : 'bg-transparent'
            }`}
          />
          <div
            className={`h-full flex-1 rounded-full transition-all duration-300 ${
              score >= 2 ? color : 'bg-transparent'
            }`}
          />
          <div
            className={`h-full flex-1 rounded-full transition-all duration-300 ${
              score >= 3 ? color : 'bg-transparent'
            }`}
          />
        </div>
        <span className={`font-semibold text-xs ml-1 ${textColor}`}>
          {label}
        </span>
      </div>

      {/* Criteria checklist (only shows missing criteria) */}
      {(!hasMinLength || !withinMaxLength || !(hasUpper && hasLower) || !hasNumber || !hasSpecial) && (
        <div className="grid grid-cols-2 gap-x-2 gap-y-1 pt-1 text-[11px] text-gray-600">
          {!hasMinLength && (
            <div className="flex items-center gap-1.5 text-red-500">
              <i className="fas fa-circle text-[6px]"></i>
              <span>At least 10 characters</span>
            </div>
          )}
          {!withinMaxLength && (
            <div className="flex items-center gap-1.5 text-red-500">
              <i className="fas fa-circle text-[6px]"></i>
              <span>Max 16 characters</span>
            </div>
          )}
          {!(hasUpper && hasLower) && (
            <div className="flex items-center gap-1.5 text-red-500">
              <i className="fas fa-circle text-[6px]"></i>
              <span>Upper & lowercase</span>
            </div>
          )}
          {!hasNumber && (
            <div className="flex items-center gap-1.5 text-red-500">
              <i className="fas fa-circle text-[6px]"></i>
              <span>At least 1 number</span>
            </div>
          )}
          {!hasSpecial && (
            <div className="flex items-center gap-1.5 text-red-500">
              <i className="fas fa-circle text-[6px]"></i>
              <span>At least 1 symbol</span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export default PasswordStrengthIndicator
