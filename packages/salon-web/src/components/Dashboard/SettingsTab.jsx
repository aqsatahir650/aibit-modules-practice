import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { LEGAL_ROUTES } from '../../constants/legal'
import PasswordStrengthIndicator from '../common/PasswordStrengthIndicator'

const SettingsTab = ({
  showChangePassword,
  setShowChangePassword,
  passwordData,
  passwordErrors,
  passwordSuccess,
  passwordLoading,
  passwordError,
  handlePasswordChange,
  handlePasswordSubmit,
  handleDeactivateAccount,
  handleLogout,
  passwordMode = null, // null | 'set' | 'change'
  onForgotCurrentPassword,
}) => {
  const modeReady = passwordMode === 'set' || passwordMode === 'change'
  const isSetPassword = passwordMode === 'set'
  const sectionTitle = isSetPassword ? 'Set a Password' : 'Update Password'
  const successMessage = isSetPassword
    ? 'Password set successfully! You can now sign in with email or Google.'
    : 'Password updated successfully!'
  const submitLabel = isSetPassword ? 'Set Password' : 'Update Password'
  const loadingLabel = isSetPassword ? 'Setting Password...' : 'Updating Password...'

  const [showCurrentPassword, setShowCurrentPassword] = useState(false)
  const [showNewPassword, setShowNewPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)

  const handleTogglePassword = () => {
    if (!modeReady) return
    setShowChangePassword(!showChangePassword)
  }

  return (
    <div className="p-6 sm:p-8">
      <h2 className="text-2xl font-bold text-gray-900 mb-6">Settings</h2>
      
      <div className="space-y-4">
        {/* Hide until mode is known so Google users never see Change Password flash */}
        {!modeReady ? (
          <div className="w-full bg-gray-50 rounded-lg p-4 flex items-center text-gray-500">
            <i className="fas fa-key text-primary text-xl mr-4"></i>
            <span className="font-medium">Password</span>
            <i className="fas fa-spinner fa-spin text-gray-400 ml-3 text-sm" aria-hidden="true" />
          </div>
        ) : (
          <button 
            type="button"
            onClick={handleTogglePassword}
            className="w-full text-left bg-gray-50 hover:bg-gray-100 rounded-lg p-4 transition flex items-center justify-between"
          >
            <div className="flex items-center">
              <i className="fas fa-key text-primary text-xl mr-4"></i>
              <span className="font-medium text-gray-900">{sectionTitle}</span>
            </div>
            <i className={`fas fa-chevron-${showChangePassword ? 'down' : 'right'} text-gray-400 transition`}></i>
          </button>
        )}
        
        {showChangePassword && modeReady && (
          <div className="bg-gray-50 rounded-lg p-6 ml-4 border-l-4 border-primary">
            <h3 className="font-bold text-lg text-gray-900 mb-2">{sectionTitle}</h3>
            {isSetPassword && (
              <p className="text-sm text-gray-600 mb-4">
                You signed in with Google. Create a password so you can also sign in with your email next time.
              </p>
            )}
            
            {passwordSuccess && (
              <div className="bg-green-50 border border-green-200 rounded-lg p-4 mb-4">
                <div className="flex items-center">
                  <i className="fas fa-check-circle text-green-600 mr-2"></i>
                  <p className="text-green-800 font-medium">{successMessage}</p>
                </div>
              </div>
            )}

            {passwordError && (
              <div className="bg-red-50 border border-red-200 rounded-lg p-4 mb-4">
                <div className="flex items-center">
                  <i className="fas fa-exclamation-circle text-red-600 mr-2"></i>
                  <p className="text-red-800 font-medium">{passwordError}</p>
                </div>
              </div>
            )}
            
            <form onSubmit={handlePasswordSubmit} className="space-y-4">
              {!isSetPassword && (
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Current Password<span className="text-red-500"> *</span>
                  </label>
                  <div className="relative">
                    <input
                      type={showCurrentPassword ? 'text' : 'password'}
                      name="currentPassword"
                      value={passwordData.currentPassword}
                      onChange={handlePasswordChange}
                      className={`w-full px-4 pr-11 py-3 border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent ${
                        passwordErrors.currentPassword ? 'border-red-500' : 'border-gray-300'
                      }`}
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPassword((v) => !v)}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 focus:outline-none transition-colors"
                      aria-label={showCurrentPassword ? 'Hide current password' : 'Show current password'}
                    >
                      <i className={`fas ${showCurrentPassword ? 'fa-eye-slash' : 'fa-eye'}`} />
                    </button>
                  </div>
                  {passwordErrors.currentPassword && (
                    <p className="text-red-500 text-xs mt-1">{passwordErrors.currentPassword}</p>
                  )}
                  {typeof onForgotCurrentPassword === 'function' && (
                    <button
                      type="button"
                      onClick={onForgotCurrentPassword}
                      className="mt-2 text-sm text-primary hover:underline font-medium"
                    >
                      Forgot current password?
                    </button>
                  )}
                </div>
              )}
              
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  {isSetPassword ? 'Password' : 'New Password'}
                  <span className="text-red-500"> *</span>
                </label>
                <div className="relative">
                  <input
                    type={showNewPassword ? 'text' : 'password'}
                    name="newPassword"
                    value={passwordData.newPassword}
                    onChange={handlePasswordChange}
                    maxLength={16}
                    className={`w-full px-4 pr-11 py-3 border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent ${
                      passwordErrors.newPassword ? 'border-red-500' : 'border-gray-300'
                    }`}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((v) => !v)}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 focus:outline-none transition-colors"
                    aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                  >
                    <i className={`fas ${showNewPassword ? 'fa-eye-slash' : 'fa-eye'}`} />
                  </button>
                </div>
                {passwordErrors.newPassword && (
                  <p className="text-red-500 text-xs mt-1">{passwordErrors.newPassword}</p>
                )}
                <PasswordStrengthIndicator password={passwordData.newPassword} />
              </div>
              
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  {isSetPassword ? 'Confirm Password' : 'Confirm New Password'}
                  <span className="text-red-500"> *</span>
                </label>
                <div className="relative">
                  <input
                    type={showConfirmPassword ? 'text' : 'password'}
                    name="confirmPassword"
                    value={passwordData.confirmPassword}
                    onChange={handlePasswordChange}
                    maxLength={16}
                    className={`w-full px-4 pr-11 py-3 border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent ${
                      passwordErrors.confirmPassword ? 'border-red-500' : 'border-gray-300'
                    }`}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((v) => !v)}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 focus:outline-none transition-colors"
                    aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                  >
                    <i className={`fas ${showConfirmPassword ? 'fa-eye-slash' : 'fa-eye'}`} />
                  </button>
                </div>
                {passwordErrors.confirmPassword && (
                  <p className="text-red-500 text-xs mt-1">{passwordErrors.confirmPassword}</p>
                )}
              </div>
              
              <button
                type="submit"
                disabled={passwordLoading}
                className="w-full bg-secondary text-white py-3 rounded-lg hover:bg-gray-800 transition font-semibold disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {passwordLoading ? (
                  <>
                    <i className="fas fa-spinner fa-spin"></i>
                    <span>{loadingLabel}</span>
                  </>
                ) : (
                  submitLabel
                )}
              </button>
            </form>
          </div>
        )}
        
        <Link
          to={LEGAL_ROUTES.privacy}
          state={{ from: 'settings' }}
          className="w-full text-left bg-gray-50 hover:bg-gray-100 rounded-lg p-4 transition flex items-center justify-between"
        >
          <div className="flex items-center">
            <i className="fas fa-shield-alt text-primary text-xl mr-4"></i>
            <span className="font-medium text-gray-900">Privacy Policy</span>
          </div>
          <i className="fas fa-chevron-right text-gray-400"></i>
        </Link>

        <Link
          to={LEGAL_ROUTES.termsOfService}
          state={{ from: 'settings' }}
          className="w-full text-left bg-gray-50 hover:bg-gray-100 rounded-lg p-4 transition flex items-center justify-between"
        >
          <div className="flex items-center">
            <i className="fas fa-file-contract text-primary text-xl mr-4"></i>
            <span className="font-medium text-gray-900">Terms of Service</span>
          </div>
          <i className="fas fa-chevron-right text-gray-400"></i>
        </Link>

        <Link
          to={LEGAL_ROUTES.termsOfUse}
          state={{ from: 'settings' }}
          className="w-full text-left bg-gray-50 hover:bg-gray-100 rounded-lg p-4 transition flex items-center justify-between"
        >
          <div className="flex items-center">
            <i className="fas fa-gavel text-primary text-xl mr-4"></i>
            <span className="font-medium text-gray-900">Terms of Use</span>
          </div>
          <i className="fas fa-chevron-right text-gray-400"></i>
        </Link>
        
        <div className="border-t pt-4 mt-4">
          <button
            onClick={handleDeactivateAccount}
            className="w-full text-left bg-red-50 hover:bg-red-100 rounded-lg p-4 transition flex items-center justify-between text-red-600 mb-3"
          >
            <div className="flex items-center">
              <i className="fas fa-user-slash text-xl mr-4"></i>
              <span className="font-medium">Delete Account</span>
            </div>
          </button>
          
          <button
            onClick={handleLogout}
            className="w-full text-left bg-red-50 hover:bg-red-100 rounded-lg p-4 transition flex items-center justify-between text-red-600"
          >
            <div className="flex items-center">
              <i className="fas fa-sign-out-alt text-xl mr-4"></i>
              <span className="font-medium">Logout</span>
            </div>
          </button>
        </div>
        
        <div className="text-center pt-6 border-t mt-6">
          <p className="text-sm text-gray-500">App Version 1.0.0 (1)</p>
        </div>
      </div>
    </div>
  )
}

export default SettingsTab
