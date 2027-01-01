// UX-only validators — server re-validates on register/profile/password APIs.
// Prefer showing API error messages after submit; these helpers are instant feedback only.
const EMAIL_REGEX =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*\.[a-zA-Z]{2,}$/

const NAME_REGEX = /^[a-zA-Z\s'-]+$/

const KNOWN_PHONE_LIMITS = {
  1: { min: 10, max: 10 },
  92: { min: 10, max: 10 },
  44: { min: 10, max: 10 },
  91: { min: 10, max: 10 },
  61: { min: 9, max: 9 },
}

const ALLOWED_GENDERS = new Set(['male', 'female', 'other', 'prefer_not_to_say'])

/** Canonical API gender values + UI labels (keep selects in sync with backend). */
export const GENDER_OPTIONS = [
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
  { value: 'other', label: 'Other' },
  { value: 'prefer_not_to_say', label: 'Prefer not to say' },
]

/** Normalize any stored/UI gender string to an API value, or '' if unknown. */
export const normalizeGenderValue = (gender) => {
  if (!gender || !String(gender).trim()) return ''
  const raw = String(gender).trim().toLowerCase().replace(/\s+/g, '_')
  const aliases = {
    female: 'female',
    male: 'male',
    other: 'other',
    prefer_not_to_say: 'prefer_not_to_say',
    'prefer not to say': 'prefer_not_to_say',
  }
  const value = aliases[raw] || raw
  return ALLOWED_GENDERS.has(value) ? value : ''
}

export const DOB_MIN_AGE_YEARS = 0
export const DOB_MAX_AGE_YEARS = 150

// ==========================================
// EMAIL VALIDATION
// ==========================================
export const validateEmail = (email) => {
  const value = typeof email === 'string' ? email.trim() : ''

  if (!value) {
    return { isValid: false, message: 'Email is required' }
  }

  if (/\s/.test(value)) {
    return { isValid: false, message: 'Email cannot contain spaces' }
  }

  if (value.length > 254 || !EMAIL_REGEX.test(value)) {
    return { isValid: false, message: 'Please enter a valid email address' }
  }

  return { isValid: true, message: '' }
}

// ==========================================
// PHONE VALIDATION
// ==========================================
export const getNationalPhoneLimits = (countryCode = '') => {
  const code = String(countryCode || '').replace(/\D/g, '')
  if (KNOWN_PHONE_LIMITS[code]) return KNOWN_PHONE_LIMITS[code]
  const e164MaxNational = Math.max(4, 15 - (code.length || 0))
  return { min: 7, max: e164MaxNational }
}

export const normalizeNationalPhoneDigits = (raw, countryCode = '') => {
  let digits = String(raw ?? '').replace(/\D/g, '')
  const codeDigits = String(countryCode || '').replace(/\D/g, '')
  const limits = getNationalPhoneLimits(countryCode)

  if (codeDigits) {
    const with00 = `00${codeDigits}`
    if (digits.startsWith(with00)) {
      digits = digits.slice(with00.length)
    } else if (digits.startsWith(codeDigits) && digits.length > limits.max) {
      digits = digits.slice(codeDigits.length)
    }
  }

  if (digits.startsWith('0') && ['92', '44', '91', '61'].includes(codeDigits)) {
    digits = digits.replace(/^0+/, '')
  }

  return digits.slice(0, limits.max)
}

export const validatePhone = (phone, countryCode = '') => {
  if (!phone) {
    return { isValid: false, message: 'Phone number is required' }
  }

  const digitsOnly = normalizeNationalPhoneDigits(phone, countryCode)

  if (!digitsOnly) {
    return { isValid: false, message: 'Phone number must contain only digits' }
  }

  const { min, max } = getNationalPhoneLimits(countryCode)

  if (digitsOnly.length < min) {
    return {
      isValid: false,
      message:
        min === max
          ? `Phone number must be ${min} digits`
          : `Phone number must have at least ${min} digits`,
    }
  }

  if (digitsOnly.length > max) {
    return {
      isValid: false,
      message:
        min === max
          ? `Phone number must be ${max} digits`
          : `Phone number is too long (max ${max} digits)`,
    }
  }

  return { isValid: true, message: '' }
}

// ==========================================
// PASSWORD VALIDATION & STRENGTH
// ==========================================
/** New / changed passwords only (register, reset, change). Login is not limited. */
export const MIN_PASSWORD_LENGTH = 10
export const MAX_PASSWORD_LENGTH = 16

export const validatePassword = (password) => {
  if (!password) {
    return { isValid: false, message: 'Password is required' }
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return { isValid: false, message: 'Password must be at least 10 characters' }
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return { isValid: false, message: 'Password must not exceed 16 characters' }
  }
  return { isValid: true, message: '' }
}

export const getPasswordStrength = (password) => {
  const value = typeof password === 'string' ? password : ''
  if (!value) return { score: 0, label: '', color: '', textColor: '', feedback: [] }

  let score = 0
  const feedback = []

  // Check 1: Length in allowed range (min 10)
  if (value.length >= MIN_PASSWORD_LENGTH) {
    score += 1
  } else {
    feedback.push('At least 10 characters')
  }

  // Check 2: Mixed case
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) {
    score += 1
  } else {
    feedback.push('Uppercase and lowercase letters')
  }

  // Check 3: Numbers
  if (/\d/.test(value)) {
    score += 1
  } else {
    feedback.push('At least one number')
  }

  // Check 4: Special characters
  if (/[^A-Za-z0-9]/.test(value)) {
    score += 1
  } else {
    feedback.push('At least one symbol')
  }

  if (score <= 1) {
    return { score: 1, label: 'Weak', color: 'bg-red-500', textColor: 'text-red-600', feedback }
  }
  if (score <= 3) {
    return { score: 2, label: 'Medium', color: 'bg-amber-500', textColor: 'text-amber-600', feedback }
  }
  return { score: 3, label: 'Strong', color: 'bg-emerald-500', textColor: 'text-emerald-600', feedback: [] }
}

export const validateConfirmPassword = (password, confirmPassword) => {
  if (!confirmPassword) {
    return { isValid: false, message: 'Please confirm your password' }
  }
  if (password !== confirmPassword) {
    return { isValid: false, message: 'Passwords do not match' }
  }
  return { isValid: true, message: '' }
}

// ==========================================
// GENDER & NAME VALIDATION
// ==========================================
export const validateGender = (gender) => {
  if (!gender || !String(gender).trim()) {
    return { isValid: false, message: 'Gender is required' }
  }
  if (!normalizeGenderValue(gender)) {
    return { isValid: false, message: 'Please select a valid gender' }
  }
  return { isValid: true, message: '' }
}

export const validateName = (name, fieldName = 'Name') => {
  const value = typeof name === 'string' ? name.trim() : ''
  if (!value) {
    return { isValid: false, message: `${fieldName} is required` }
  }
  if (value.length < 2) {
    return { isValid: false, message: `${fieldName} must be at least 2 characters` }
  }
  if (!NAME_REGEX.test(value)) {
    return { isValid: false, message: `${fieldName} can only contain letters, spaces, hyphens, and apostrophes` }
  }
  return { isValid: true, message: '' }
}

// ==========================================
// DATE OF BIRTH VALIDATION
// ==========================================
export const parseISODateOnly = (dateString) => {
  if (!dateString || typeof dateString !== 'string') return null

  // Expect YYYY-MM-DD from HTML date inputs
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateString.trim())
  if (!match) return null

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])

  if (!year || month < 1 || month > 12 || day < 1 || day > 31) return null

  // Construct at local midnight to avoid timezone shifting issues
  const dt = new Date(year, month - 1, day)

  // Validate that JS didn't roll the date (e.g., 2026-02-31)
  if (
    dt.getFullYear() !== year ||
    dt.getMonth() !== month - 1 ||
    dt.getDate() !== day
  ) {
    return null
  }

  return dt
}

export const formatDateInputValue = (dateObj) => {
  if (!(dateObj instanceof Date) || Number.isNaN(dateObj.getTime())) return ''
  const yyyy = String(dateObj.getFullYear())
  const mm = String(dateObj.getMonth() + 1).padStart(2, '0')
  const dd = String(dateObj.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

export const getLatestAllowedDob = (minAge = DOB_MIN_AGE_YEARS) => {
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  if (minAge > 0) {
    return new Date(today.getFullYear() - minAge, today.getMonth(), today.getDate())
  }
  // DOB cannot be today — latest selectable day is yesterday (matches app).
  const yesterday = new Date(today)
  yesterday.setDate(yesterday.getDate() - 1)
  return yesterday
}

export const getEarliestAllowedDob = (maxAge = DOB_MAX_AGE_YEARS) => {
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  return new Date(today.getFullYear() - maxAge, today.getMonth(), today.getDate())
}

/**
 * Latest valid DOB for empty-picker wheel default (yesterday).
 * Does not prefill the field — only used inside the modal.
 */
export const getSuggestedDobDate = () => getLatestAllowedDob(0)

export const validateDateOfBirth = (dateString, { minAge = DOB_MIN_AGE_YEARS, maxAge = DOB_MAX_AGE_YEARS, required = true } = {}) => {
  if (!dateString) {
    return required
      ? { isValid: false, message: 'Date of Birth is required' }
      : { isValid: true, message: '' }
  }

  const dob = parseISODateOnly(dateString)
  if (!dob) {
    return { isValid: false, message: 'Please enter a valid Date of Birth' }
  }

  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())

  // Match app: DOB cannot be today or in the future
  if (dob.getTime() >= today.getTime()) {
    return { isValid: false, message: 'Date of Birth cannot be today or in the future' }
  }

  // Must be born on or before (today - minAge years) when minAge > 0
  if (minAge > 0) {
    const latestAllowedDob = getLatestAllowedDob(minAge)
    if (dob.getTime() > latestAllowedDob.getTime()) {
      return { isValid: false, message: `You must be at least ${minAge} years old` }
    }
  }

  const earliestAllowedDob = getEarliestAllowedDob(maxAge)
  if (dob.getTime() < earliestAllowedDob.getTime()) {
    return { isValid: false, message: 'Please enter a valid date of birth' }
  }

  return { isValid: true, message: '' }
}
