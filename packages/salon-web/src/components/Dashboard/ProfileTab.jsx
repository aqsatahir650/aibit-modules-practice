import React from 'react'
import DateOfBirthPicker from '../DateOfBirthPicker'
import CountryCodePicker from '../CountryCodePicker'
import { normalizeNationalPhoneDigits, getNationalPhoneLimits, GENDER_OPTIONS } from '../../utils/validation'

const RequiredMark = () => <span className="text-red-500"> *</span>

const ProfileTab = ({ profileData, handleProfileChange, onProfileFieldsChange, handleSaveProfile, saved }) => {
  return (
    <div className="p-6 sm:p-8">
      <h2 className="text-2xl font-bold text-gray-900 mb-6">Profile Information</h2>
      
      {saved && (
        <div className="bg-green-50 border border-green-200 rounded-lg p-4 mb-6">
          <div className="flex items-center">
            <i className="fas fa-check-circle text-green-600 mr-2"></i>
            <p className="text-green-800 font-medium">Profile updated successfully!</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">
            First Name<RequiredMark />
          </label>
          <input
            type="text"
            name="firstName"
            value={profileData.firstName}
            onChange={handleProfileChange}
            className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
            required
          />
        </div>
        
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">
            Last Name<RequiredMark />
          </label>
          <input
            type="text"
            name="lastName"
            value={profileData.lastName}
            onChange={handleProfileChange}
            className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
            required
          />
        </div>
        
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">
            Mobile Number<RequiredMark />
          </label>
          <div className="flex w-full items-stretch rounded-lg border border-gray-300 bg-white overflow-hidden divide-x divide-gray-300 focus-within:ring-2 focus-within:ring-primary focus-within:border-transparent">
              <CountryCodePicker
                selectedCountry={{ code: profileData.countryCode || '+1' }}
                onCountrySelect={(country) => {
                  onProfileFieldsChange?.({
                    countryCode: country.code,
                    phone: normalizeNationalPhoneDigits(profileData.phone, country.code),
                  })
                }}
                embedded
              />
            <input
              type="tel"
              name="phone"
              value={profileData.phone}
              onChange={(e) => {
                const digitsOnly = normalizeNationalPhoneDigits(
                  e.target.value,
                  profileData.countryCode || '+1',
                )
                handleProfileChange({ target: { name: 'phone', value: digitsOnly } })
              }}
              className="flex-1 min-w-0 px-4 py-3 border-0 bg-transparent focus:ring-0 focus:outline-none text-gray-900 placeholder:text-gray-400"
              placeholder="Phone number"
              inputMode="numeric"
              autoComplete="tel-national"
              maxLength={getNationalPhoneLimits(profileData.countryCode || '+1').max}
              required
            />
          </div>
        </div>
        
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">
            Email<RequiredMark />
          </label>
          <input
            type="email"
            name="email"
            value={profileData.email}
            onChange={handleProfileChange}
            className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
            required
          />
        </div>
        
        <div>
          <DateOfBirthPicker
            id="profile-dateOfBirth"
            label="Date of Birth"
            value={profileData.dateOfBirth || ''}
            onChange={(nextValue) => {
              handleProfileChange({
                target: { name: 'dateOfBirth', value: nextValue },
              })
            }}
            required
          />
        </div>
        
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">
            Gender<RequiredMark />
          </label>
          <select
            name="gender"
            value={profileData.gender || ''}
            onChange={handleProfileChange}
            className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
            required
          >
            <option value="" disabled hidden>
              Select gender
            </option>
            {GENDER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      
      <button
        onClick={handleSaveProfile}
        className="mt-6 bg-secondary text-white px-6 py-3 rounded-lg hover:bg-gray-800 transition font-semibold"
      >
        Save Changes
      </button>
    </div>
  )
}

export default ProfileTab
