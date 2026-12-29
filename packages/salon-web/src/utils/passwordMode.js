/**
 * Decide whether a signed-in user should "set" a password (first time, Google/OAuth)
 * or "update" an existing one (requires current password).
 */
export const resolvePasswordMode = (user) => {
  if (!user) return null

  // 1. Explicit hasPassword boolean from backend (/api/v1/auth/me or profile)
  if (user.hasPassword === true || user.has_password === true || user.password_set_by_user === 1) {
    return 'change'
  }
  if (user.hasPassword === false || user.has_password === false || user.password_set_by_user === 0) {
    return 'set'
  }

  const meta = user.user_metadata || {}
  if (meta.has_password === true || meta.password_set === true || meta.hasPassword === true) {
    return 'change'
  }
  if (meta.has_password === false || meta.password_set === false || meta.hasPassword === false) {
    return 'set'
  }

  // 2. Provider markers
  const provider = user.provider || meta.provider || localStorage.getItem('last_auth_provider')
  if (provider === 'google' || provider === 'facebook') {
    return 'set'
  }
  if (provider === 'email') {
    return 'change'
  }

  // 3. Fallbacks for legacy identities / app_metadata
  const providers = Array.isArray(user.app_metadata?.providers)
    ? user.app_metadata.providers.map(String)
    : []
  if (providers.includes('email')) {
    return 'change'
  }

  const identities = user.identities || []
  if (identities.length > 0) {
    const hasOAuthProvider = identities.some((identity) => {
      const p = identity.provider || ''
      return p !== 'email' && p !== 'phone'
    })
    const hasEmailProvider = identities.some((identity) => identity.provider === 'email')
    return hasOAuthProvider && !hasEmailProvider ? 'set' : 'change'
  }

  const appProvider = user.app_metadata?.provider
  if (appProvider && appProvider !== 'email' && appProvider !== 'phone') return 'set'
  if (appProvider === 'email') return 'change'

  return null
}

/** Mark that this account has a password (for Google users after first set). */
export const passwordSetUserData = {
  has_password: true,
  password_set: true,
  hasPassword: true,
}
