export function createAuthServices(http) {
  return {
    getConfig: () => http.get('/config'),
    me: () => http.get('/me'),
    register: (payload) => http.post('/register', payload),
    login: (payload) => http.post('/login', payload),
    logout: () => http.post('/logout'),
    refresh: () => http.refreshSessionSingleFlight(),

    requestPasswordlessOtp: (payload) => http.post('/login/otp/request', payload),
    verifyPasswordlessOtp: (payload) => http.post('/login/otp/verify', payload),
    requestMagicLink: (payload) => http.post('/login/magic-link/request', payload),
    verifyMagicLink: (payload) => http.post('/login/magic-link/verify', payload),

    verifyEmail: (payload) => http.post('/verify-email', payload),
    resendEmailVerification: (payload) => http.post('/verify-email/resend', payload),

    forgotPassword: (payload) => http.post('/forgot-password', payload),
    resendForgotPassword: (payload) => http.post('/forgot-password/resend', payload),
    verifyForgotPasswordOtp: (payload) => http.post('/forgot-password/verify', payload),
    resetPassword: (payload) => http.post('/reset-password', payload),
    changePassword: (payload) => http.post('/change-password', payload),

    getOAuthUrl: (provider) => http.get(`/oauth/${provider}/url`),
    getOAuthLinkUrl: (provider) => http.get(`/oauth/${provider}/link-url`),
    listLinkedOAuth: () => http.get('/oauth/linked'),
    unlinkOAuth: (provider) => http.delete(`/oauth/${provider}`),

    getMfaStatus: () => http.get('/mfa/status'),
    setupTotp: () => http.post('/mfa/totp/setup'),
    verifySetupTotp: (code) => http.post('/mfa/totp/verify-setup', { code }),
    verifyMfaChallenge: (payload) => http.post('/mfa/challenge', payload),
    regenerateRecoveryCodes: (currentPassword) => http.post('/mfa/recovery-codes/regenerate', { currentPassword }),
    disableMfa: (payload) => http.post('/mfa/disable', payload),

    listPasskeys: () => http.get('/passkeys'),
    getPasskeyRegistrationOptions: () => http.post('/passkeys/register/options'),
    verifyPasskeyRegistration: (payload) => http.post('/passkeys/register/verify', payload),
    getPasskeyLoginOptions: (identifier) => http.post('/passkeys/login/options', { identifier }),
    verifyPasskeyLogin: (payload) => http.post('/passkeys/login/verify', payload),
    deletePasskey: (id) => http.delete(`/passkeys/${id}`),

    updateProfile: (payload) => http.patch('/profile', payload),
    uploadAvatar: (file) => {
      const fd = new FormData();
      fd.append('avatar', file);
      return http.post('/profile/avatar', fd);
    },
    removeAvatar: () => http.delete('/profile/avatar'),
    requestEmailChange: (payload) => http.post('/account/change-email', payload),
    confirmEmailChange: (payload) => http.post('/account/change-email/confirm', payload),
    deactivateAccount: (currentPassword) => http.post('/account/deactivate', { currentPassword }),
    deleteAccount: (currentPassword) => http.post('/account/delete', { currentPassword }),
    exportData: () => http.get('/account/export'),

    listSessions: () => http.get('/sessions'),
    revokeSession: (sessionId) => http.delete(`/sessions/${sessionId}`),
    revokeOtherSessions: () => http.post('/sessions/revoke-others'),
    revokeAllSessions: () => http.post('/sessions/revoke-all'),

    validateInvitation: (token) => http.get(`/invitations/validate?token=${encodeURIComponent(token)}`),

    listTenants: () => http.get('/tenants'),
    createTenant: (payload) => http.post('/tenants', payload),
    switchTenant: (tenantId) => http.post(`/tenants/${tenantId}/switch`),
  };
}
