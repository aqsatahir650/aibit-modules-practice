import { useState, useEffect, useRef } from 'react'
import { splitMobileForProfile } from '../../../utils/countryCodes'
import { resolvePasswordMode } from '../../../utils/passwordMode'
import {
  validateDateOfBirth,
  validateEmail,
  validateName,
  validatePhone,
  validateGender,
  normalizeGenderValue,
} from '../../../utils/validation'
import { isDemoMode } from '../../../utils/demoMode'
import { deactivateAccount } from '../../../services/authService'
import { api, getApiTokens } from '../../../services/apiClient'

export function useDashboardProfile({ user, profile, refreshProfile, signOut, setAlert, navigate }) {
  const buildProfileFormData = (profileRow, authUser) => {
    const rawCode =
      profileRow?.country_code ||
      authUser?.user_metadata?.country_code ||
      authUser?.user_metadata?.countryCode ||
      '+1'
    const rawMobile =
      profileRow?.mobile ||
      authUser?.user_metadata?.mobile ||
      ''
    const { countryCode, phone } = splitMobileForProfile(rawMobile, rawCode)
    return {
      firstName: profileRow?.first_name || authUser?.user_metadata?.first_name || '',
      lastName: profileRow?.last_name || authUser?.user_metadata?.last_name || '',
      email: profileRow?.email || authUser?.email || '',
      phone,
      countryCode,
      dateOfBirth: profileRow?.date_of_birth || authUser?.user_metadata?.date_of_birth || '',
      gender: normalizeGenderValue(
        profileRow?.gender || authUser?.user_metadata?.gender || '',
      ),
      profileImageUrl:
        profileRow?.profile_image_url ||
        authUser?.user_metadata?.avatar_url ||
        authUser?.user_metadata?.picture ||
        null,
    }
  }

  const [profileData, setProfileData] = useState(() => buildProfileFormData(profile, user))
  const [uploadingImage, setUploadingImage] = useState(false)
  const [imagePreview, setImagePreview] = useState(null)

  // Track if profile data has been initialized and if there are unsaved changes
  const profileInitializedRef = useRef(false)
  const lastSavedProfileRef = useRef(null)
  const hasUnsavedChangesRef = useRef(false)

  // Initialize profile data only once on mount or when profile first loads
  useEffect(() => {
    if (profile && !profileInitializedRef.current) {
      const initialData = buildProfileFormData(profile, user)
      setProfileData(initialData)
      lastSavedProfileRef.current = JSON.stringify(initialData)
      profileInitializedRef.current = true
      setImagePreview(null)
    }
  }, [profile, user])

  // Sync profile data after successful save (when refreshProfile updates the profile)
  useEffect(() => {
    if (profile && profileInitializedRef.current) {
      const updatedData = buildProfileFormData(profile, user)
      const currentProfileString = JSON.stringify(updatedData)

      // Only update if the saved profile differs from current state
      if (currentProfileString !== lastSavedProfileRef.current) {
        setProfileData((prev) => ({
          ...prev,
          profileImageUrl: updatedData.profileImageUrl ?? prev.profileImageUrl,
          firstName: hasUnsavedChangesRef.current ? prev.firstName : updatedData.firstName,
          lastName: hasUnsavedChangesRef.current ? prev.lastName : updatedData.lastName,
          email: hasUnsavedChangesRef.current ? prev.email : updatedData.email,
          phone: hasUnsavedChangesRef.current ? prev.phone : updatedData.phone,
          countryCode: hasUnsavedChangesRef.current ? prev.countryCode : updatedData.countryCode,
          dateOfBirth: hasUnsavedChangesRef.current ? prev.dateOfBirth : updatedData.dateOfBirth,
          gender: hasUnsavedChangesRef.current ? prev.gender : updatedData.gender,
        }))
        lastSavedProfileRef.current = currentProfileString
      }
    }
  }, [profile, user])

  const [saved, setSaved] = useState(false)
  const [showChangePassword, setShowChangePassword] = useState(false)
  const [showDeactivateModal, setShowDeactivateModal] = useState(false)
  const [deactivatePassword, setDeactivatePassword] = useState('')
  const [deactivatePasswordError, setDeactivatePasswordError] = useState('')
  const [verifyingDeactivatePassword, setVerifyingDeactivatePassword] = useState(false)
  const [passwordData, setPasswordData] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  })
  const [passwordErrors, setPasswordErrors] = useState({})
  const [passwordSuccess, setPasswordSuccess] = useState(false)
  const [passwordLoading, setPasswordLoading] = useState(false)
  const [passwordError, setPasswordError] = useState('')
  const [passwordMode, setPasswordMode] = useState(null) // null | 'set' | 'change'

  useEffect(() => {
    let cancelled = false
    const checkAuthIdentities = async () => {
      try {
        const tokens = getApiTokens()
        if (!tokens.access) {
          if (!cancelled) setPasswordMode('change')
          return
        }

        const early = resolvePasswordMode(user)
        if (!cancelled && early) setPasswordMode(early)

        const [packed, me] = await Promise.all([
          api.profile().catch(() => null),
          api.me().catch(() => null),
        ])

        const hasPassword = me?.hasPassword ?? packed?.user?.hasPassword ?? user?.hasPassword
        let mode = 'change'

        if (hasPassword === false) {
          mode = 'set'
        } else if (hasPassword === true) {
          mode = 'change'
        } else {
          const authUser = {
            ...(user || {}),
            email: packed?.user?.email || user?.email,
            provider: localStorage.getItem('last_auth_provider') || user?.provider,
            user_metadata: {
              ...(user?.user_metadata || {}),
              ...(packed?.profile || {}),
            },
          }
          mode = resolvePasswordMode(authUser) || (localStorage.getItem('last_auth_provider') === 'google' ? 'set' : 'change')
        }

        if (!cancelled) {
          setPasswordMode(mode)
        }
      } catch {
        if (!cancelled) setPasswordMode('change')
      }
    }
    checkAuthIdentities()
    return () => {
      cancelled = true
    }
  }, [user?.id])

  const handleProfileChange = (e) => {
    const { name, value } = e.target || {}
    setProfileData((prev) => {
      const updatedData = {
        ...prev,
        [name]: value,
      }
      setSaved(false)
      hasUnsavedChangesRef.current = true
      const currentStateString = JSON.stringify(updatedData)
      if (currentStateString === lastSavedProfileRef.current) {
        hasUnsavedChangesRef.current = false
      }
      return updatedData
    })
  }

  const handleProfileFieldsChange = (fields) => {
    if (!fields || typeof fields !== 'object') return
    setProfileData((prev) => {
      const updatedData = {
        ...prev,
        ...fields,
      }
      setSaved(false)
      hasUnsavedChangesRef.current = true
      const currentStateString = JSON.stringify(updatedData)
      if (currentStateString === lastSavedProfileRef.current) {
        hasUnsavedChangesRef.current = false
      }
      return updatedData
    })
  }

  // Upload profile image to Storage
  const handleImageUpload = async (event) => {
    const file = event.target.files?.[0]
    if (!file) return

    // Validate file type
    if (!file.type.startsWith('image/')) {
      setAlert({
        show: true,
        type: 'error',
        title: 'Invalid File',
        message: 'Please select an image file.',
      })
      return
    }

    // Validate file size (max 5MB)
    if (file.size > 5 * 1024 * 1024) {
      setAlert({
        show: true,
        type: 'error',
        title: 'File Too Large',
        message: 'Image must be less than 5MB.',
      })
      return
    }

    setUploadingImage(true)

    try {
      // Create preview
      const reader = new FileReader()
      reader.onloadend = () => {
        setImagePreview(reader.result)
      }
      reader.readAsDataURL(file)

      // Campaign demo: preview only, nothing is uploaded or saved
      if (isDemoMode()) {
        setAlert({
          show: true,
          type: 'success',
          title: 'Demo Mode',
          message: 'Picture updated for this demo session only — nothing is saved.',
        })
        setUploadingImage(false)
        event.target.value = ''
        return
      }

      console.log('📤 Uploading profile image')

      const uploaded = await api.upload(file, 'profile-images')
      const publicUrl = uploaded?.publicUrl || uploaded?.url || uploaded?.public_url
      if (!publicUrl) {
        throw new Error('Upload succeeded but no public URL was returned')
      }

      console.log('✅ Public URL:', publicUrl)

      setProfileData((prev) => ({
        ...prev,
        profileImageUrl: publicUrl,
      }))

      await api.updateProfile({ profile_image_url: publicUrl })

      // Refresh profile to get updated data
      await refreshProfile()

      setAlert({
        show: true,
        type: 'success',
        title: 'Success',
        message: 'Profile picture updated successfully!',
      })
    } catch (error) {
      console.error('❌ Error uploading profile image:', error)
      setAlert({
        show: true,
        type: 'error',
        title: 'Upload Failed',
        message: error.message || 'Failed to upload profile picture. Please try again.',
      })
      setImagePreview(null)
    } finally {
      setUploadingImage(false)
      event.target.value = ''
    }
  }

  const handleSaveProfile = async () => {
    try {
      const firstNameValidation = validateName(profileData.firstName, 'First name')
      if (!firstNameValidation.isValid) {
        setAlert({
          show: true,
          type: 'error',
          title: 'Invalid First Name',
          message: firstNameValidation.message,
        })
        return
      }

      const lastNameValidation = validateName(profileData.lastName, 'Last name')
      if (!lastNameValidation.isValid) {
        setAlert({
          show: true,
          type: 'error',
          title: 'Invalid Last Name',
          message: lastNameValidation.message,
        })
        return
      }

      const phoneValidation = validatePhone(profileData.phone, profileData.countryCode || '')
      if (!phoneValidation.isValid) {
        setAlert({
          show: true,
          type: 'error',
          title: 'Invalid Mobile Number',
          message: phoneValidation.message,
        })
        return
      }

      const emailValidation = validateEmail(profileData.email)
      if (!emailValidation.isValid) {
        setAlert({
          show: true,
          type: 'error',
          title: 'Invalid Email',
          message: emailValidation.message,
        })
        return
      }

      const dobValidation = validateDateOfBirth(profileData.dateOfBirth, { minAge: 0, required: true })
      if (!dobValidation.isValid) {
        setAlert({
          show: true,
          type: 'error',
          title: 'Invalid Date of Birth',
          message: dobValidation.message,
        })
        return
      }

      const genderValidation = validateGender(profileData.gender)
      if (!genderValidation.isValid) {
        setAlert({
          show: true,
          type: 'error',
          title: 'Invalid Gender',
          message: genderValidation.message,
        })
        return
      }

      const updateData = {
        first_name: profileData.firstName.trim(),
        last_name: profileData.lastName.trim(),
        mobile: profileData.phone.trim(),
        country_code: profileData.countryCode?.trim() || null,
        date_of_birth: profileData.dateOfBirth.trim(),
        gender: normalizeGenderValue(profileData.gender),
        profile_image_url: profileData.profileImageUrl || null,
        updated_at: new Date().toISOString(),
      }

      if (isDemoMode()) {
        hasUnsavedChangesRef.current = false
        setSaved(true)
        setTimeout(() => setSaved(false), 3000)
        setAlert({
          show: true,
          type: 'success',
          title: 'Demo Mode',
          message: 'Profile updated for this demo session only — nothing is saved.',
        })
        return
      }

      try {
        await api.updateProfile({
          first_name: updateData.first_name,
          last_name: updateData.last_name,
          mobile: updateData.mobile,
          country_code: updateData.country_code,
          date_of_birth: updateData.date_of_birth,
          gender: updateData.gender,
          profile_image_url: updateData.profile_image_url,
        })
      } catch (error) {
        console.error('Error updating profile:', error)
        setAlert({
          show: true,
          type: 'error',
          title: 'Error',
          message: 'Failed to update profile. Please try again.',
        })
        return
      }

      const savedStateString = JSON.stringify({
        firstName: profileData.firstName,
        lastName: profileData.lastName,
        email: profileData.email,
        phone: profileData.phone,
        countryCode: profileData.countryCode,
        dateOfBirth: profileData.dateOfBirth,
        gender: profileData.gender,
        profileImageUrl: profileData.profileImageUrl || null,
      })
      lastSavedProfileRef.current = savedStateString
      hasUnsavedChangesRef.current = false

      await refreshProfile()

      setSaved(true)
      setTimeout(() => setSaved(false), 3000)
    } catch (error) {
      console.error('Error saving profile:', error)
      setAlert({
        show: true,
        type: 'error',
        title: 'Error',
        message: 'An unexpected error occurred. Please try again.',
      })
    }
  }

  const performDeactivation = async (password = '') => {
    try {
      if (isDemoMode()) {
        setAlert({
          show: true,
          type: 'info',
          title: 'Demo Mode',
          message: 'Account deactivation is disabled in the demo.',
        })
        return
      }

      const result = await deactivateAccount(password)

      if (!result.success) {
        setAlert({
          show: true,
          type: 'error',
          title: 'Error',
          message: result.error || 'Unable to delete account right now.',
        })
        return
      }

      setAlert({
        show: true,
        type: 'success',
        title: 'Account Deleted',
        message: 'Your account has been deleted. You will be signed out now.',
        onConfirm: async () => {
          await signOut()
          navigate('/')
        },
      })
    } catch (error) {
      console.error('Account deactivation error:', error)
      setAlert({
        show: true,
        type: 'error',
        title: 'Error',
        message: error.message || 'Unable to delete account right now.',
      })
    }
  }

  const handleDeactivateAccount = async () => {
    try {
      const tokens = getApiTokens()
      if (!tokens.access) {
        setAlert({
          show: true,
          type: 'error',
          title: 'Error',
          message: 'Unable to verify account. Please try again.',
        })
        return
      }

      const currentUser = user
      if (!currentUser) {
        setAlert({
          show: true,
          type: 'error',
          title: 'Error',
          message: 'Unable to verify account. Please try again.',
        })
        return
      }

      const identities = currentUser.identities || []
      const hasOAuthProvider = identities.some((identity) => {
        const provider = identity.provider || ''
        return provider !== 'email' && provider !== 'phone'
      })

      const hasEmailProvider = identities.some((identity) => identity.provider === 'email')
      const isOAuthOnly = (hasOAuthProvider && !hasEmailProvider) || passwordMode === 'set'

      if (isOAuthOnly) {
        console.log('✅ User logged in via OAuth only - skipping password verification for deactivation')
        setAlert({
          show: true,
          type: 'confirm',
          title: 'Delete Account',
          message:
            'Deleting your account will permanently remove your profile and sign you out. This action cannot be undone.\n\nDo you want to continue?',
          confirmText: 'Delete',
          cancelText: 'Cancel',
          onConfirm: async () => {
            setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null })
            await performDeactivation()
          },
          onCancel: () => {
            setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null })
          },
        })
      } else {
        setAlert({
          show: true,
          type: 'confirm',
          title: 'Delete Account',
          message:
            'Deleting your account will permanently remove your profile and sign you out. This action cannot be undone.\n\nDo you want to continue?',
          confirmText: 'Delete',
          cancelText: 'Cancel',
          onConfirm: () => {
            setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null })
            setDeactivatePassword('')
            setDeactivatePasswordError('')
            setShowDeactivateModal(true)
          },
          onCancel: () => {
            setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null })
          },
        })
      }
    } catch (error) {
      console.error('Error checking user authentication method:', error)
      setAlert({
        show: true,
        type: 'confirm',
        title: 'Delete Account',
        message:
          'Deleting your account will permanently remove your profile and sign you out. This action cannot be undone.\n\nDo you want to continue?',
        confirmText: 'Delete',
        cancelText: 'Cancel',
        onConfirm: () => {
          setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null })
          setDeactivatePassword('')
          setDeactivatePasswordError('')
          setShowDeactivateModal(true)
        },
        onCancel: () => {
          setAlert({ show: false, type: 'info', title: '', message: '', onConfirm: null, onCancel: null })
        },
      })
    }
  }

  const handleDeactivatePasswordSubmit = async () => {
    if (!deactivatePassword.trim()) {
      setDeactivatePasswordError('Password is required')
      return
    }

    setVerifyingDeactivatePassword(true)
    setDeactivatePasswordError('')

    try {
      const tokens = getApiTokens()
      if (!tokens.access) {
        setDeactivatePasswordError('No user found.')
        setVerifyingDeactivatePassword(false)
        return
      }

      const me = await api.me()
      const email = me?.email || user?.email
      if (!email) {
        setDeactivatePasswordError('Unable to verify email for this account.')
        setVerifyingDeactivatePassword(false)
        return
      }

      try {
        await api.login(email, deactivatePassword)
      } catch {
        setDeactivatePasswordError('Incorrect password. Please try again.')
        setVerifyingDeactivatePassword(false)
        return
      }

      const passwordToUse = deactivatePassword
      setShowDeactivateModal(false)
      setDeactivatePassword('')
      await performDeactivation(passwordToUse)
    } catch (error) {
      console.error('Password verification failed:', error)
      setDeactivatePasswordError('Unable to verify password right now.')
    } finally {
      setVerifyingDeactivatePassword(false)
    }
  }

  const handleLogout = async () => {
    try {
      const result = await signOut()

      if (result && !result.success) {
        console.error('Error signing out:', result.error)
        setAlert({
          show: true,
          type: 'error',
          title: 'Logout Failed',
          message: 'Failed to logout. Please try again.',
        })
        return
      }

      localStorage.removeItem('user')
      localStorage.removeItem('favorites')
      localStorage.removeItem('bookings')
      localStorage.removeItem('readNotifications')

      navigate('/', { replace: true })
      console.log('✅ Logged out successfully')
    } catch (error) {
      console.error('Unexpected error during logout:', error)
      setAlert({
        show: true,
        type: 'error',
        title: 'Logout Error',
        message: 'An unexpected error occurred. Please try again.',
      })
    }
  }

  const handlePasswordChange = (e) => {
    const { name, value } = e.target
    setPasswordData({
      ...passwordData,
      [name]: value,
    })
    if (passwordErrors[name]) {
      setPasswordErrors({
        ...passwordErrors,
        [name]: '',
      })
    }
  }

  const handlePasswordSubmit = async (e) => {
    e.preventDefault()
    setPasswordError('')
    if (passwordMode !== 'set' && passwordMode !== 'change') {
      return
    }
    const newErrors = {}
    const isSetPassword = passwordMode === 'set'

    if (!isSetPassword && !passwordData.currentPassword) {
      newErrors.currentPassword = 'Current password is required'
    }

    if (!passwordData.newPassword) {
      newErrors.newPassword = 'New password is required'
    } else if (passwordData.newPassword.length < 10) {
      newErrors.newPassword = 'Password must be at least 10 characters'
    } else if (passwordData.newPassword.length > 16) {
      newErrors.newPassword = 'Password must not exceed 16 characters'
    }

    if (passwordData.newPassword !== passwordData.confirmPassword) {
      newErrors.confirmPassword = 'Passwords do not match'
    }

    if (!isSetPassword && passwordData.currentPassword === passwordData.newPassword) {
      newErrors.newPassword = 'New password must be different from current password'
    }

    setPasswordErrors(newErrors)

    if (Object.keys(newErrors).length === 0) {
      setPasswordLoading(true)
      setPasswordError('')

      try {
        const tokens = getApiTokens()
        const me = tokens.access ? await api.me().catch(() => null) : null
        const currentEmail = me?.email || user?.email
        if (!currentEmail) {
          setPasswordError('Unable to get user information. Please try again.')
          setPasswordLoading(false)
          return
        }

        try {
          await api.changePassword(
            isSetPassword ? undefined : passwordData.currentPassword,
            passwordData.newPassword
          )
        } catch (updateError) {
          const message = updateError?.message || 'Failed to update password. Please try again.'
          if (!isSetPassword && /current password|incorrect|unauthorized/i.test(message)) {
            setPasswordErrors({
              currentPassword: 'Current password is incorrect',
            })
            setPasswordLoading(false)
            return
          }
          setPasswordError(message)
          setPasswordLoading(false)
          return
        }

        localStorage.setItem('last_auth_provider', 'email')
        setPasswordMode('change')
        if (user) {
          user.hasPassword = true
        }
        setPasswordSuccess(true)
        setPasswordData({
          currentPassword: '',
          newPassword: '',
          confirmPassword: '',
        })
        setPasswordError('')
        setPasswordLoading(false)

        // Logged-in "change password" → sign out and open login (same as app).
        if (!isSetPassword) {
          sessionStorage.setItem('open_login_after_reset', 'true')
          sessionStorage.setItem(
            'auth_success_message',
            'Your password was updated. Please sign in with your new password.',
          )
          try {
            await signOut()
          } catch {
            /* still leave the dashboard */
          }
          localStorage.removeItem('user')
          navigate('/', { replace: true })
          return
        }

        setTimeout(() => {
          setPasswordSuccess(false)
          setShowChangePassword(false)
        }, 2000)
      } catch (error) {
        console.error('Password update error:', error)
        setPasswordError('An unexpected error occurred. Please try again.')
        setPasswordLoading(false)
      }
    }
  }

  const getInitials = () => {
    return `${profileData.firstName?.[0] || 'A'}${profileData.lastName?.[0] || 'T'}`.toUpperCase()
  }

  return {
    profileData,
    setProfileData,
    saved,
    setSaved,
    uploadingImage,
    imagePreview,
    setImagePreview,
    handleProfileChange,
    handleProfileFieldsChange,
    handleImageUpload,
    handleSaveProfile,
    getInitials,

    // Password
    showChangePassword,
    setShowChangePassword,
    passwordData,
    setPasswordData,
    passwordErrors,
    passwordSuccess,
    passwordLoading,
    passwordError,
    passwordMode,
    handlePasswordChange,
    handlePasswordSubmit,

    // Deactivate
    showDeactivateModal,
    setShowDeactivateModal,
    deactivatePassword,
    setDeactivatePassword,
    deactivatePasswordError,
    setDeactivatePasswordError,
    verifyingDeactivatePassword,
    handleDeactivateAccount,
    handleDeactivatePasswordSubmit,
    performDeactivation,

    // Logout
    handleLogout,
  }
}
