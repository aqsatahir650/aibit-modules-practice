export const DEFAULT_ROUTES = {
  login: '/login',
  register: '/register',
  forgotPassword: '/forgot-password',
  resetPassword: '/reset-password',
  verifyEmail: '/verify-email',
  verifyOtp: '/verify-otp',
  mfa: '/mfa',
  profile: '/profile',
  security: '/account/security',
  sessions: '/account/sessions',
  settings: '/account/settings',
  adminUsers: '/admin/users',
  adminRoles: '/admin/roles',
  adminPermissions: '/admin/permissions',
  unauthorized: '/unauthorized',
  afterLogin: '/profile',
  afterRegister: '/profile',
  afterLogout: '/login',
};

export const DEFAULT_THEME = {
  mode: 'light', // 'light' | 'dark' | 'system'
  layout: 'centered', // 'centered' | 'split' | 'minimal' | 'compact' | 'embedded'
  dir: 'ltr', // 'ltr' | 'rtl'
  brandName: 'Universal Auth',
  logoUrl: '',
  illustrationTitle: 'Identity & Access Infrastructure',
  illustrationSubtitle: 'Configurable authentication, multi-factor verification, passkeys, and role-based access control.',
  tokens: {},
};

export const DEFAULT_LABELS = {
  en: {
    loginTitle: 'Sign in to your account',
    loginSubtitle: 'Enter your credentials to sign in.',
    registerTitle: 'Create an account',
    registerSubtitle: 'Complete the required fields below to get started.',
    forgotPasswordTitle: 'Recover your password',
    forgotPasswordSubtitle: 'Enter your email address to receive an email verification code.',
    resetPasswordTitle: 'Set a new password',
    verifyEmailTitle: 'Verify your email address',
    mfaTitle: 'Two-factor verification',
    mfaSubtitle: 'Enter the 6-digit code from your authenticator app or use a recovery code.',
    signInBtn: 'Sign in',
    createAccountBtn: 'Create account',
    rememberMe: 'Keep me signed in',
    forgotPasswordLink: 'Forgot password?',
    noAccountPrompt: "Don't have an account?",
    haveAccountPrompt: 'Already have an account?',
    signUpLink: 'Create account',
    signInLink: 'Sign in',
    loading: 'Working...',
    logoutBtn: 'Log out',
    profileTitle: 'Your profile',
  },
};

function resolveDefaultApiBaseUrl() {
  if (
    typeof import.meta !== 'undefined' &&
    import.meta.env &&
    import.meta.env.VITE_AUTH_API_URL
  ) {
    return import.meta.env.VITE_AUTH_API_URL;
  }

  if (
    typeof process !== 'undefined' &&
    process.env?.NEXT_PUBLIC_AUTH_API_URL
  ) {
    return process.env.NEXT_PUBLIC_AUTH_API_URL;
  }

  if (
    typeof process !== 'undefined' &&
    process.env?.VITE_AUTH_API_URL
  ) {
    return process.env.VITE_AUTH_API_URL;
  }

  return '/api/v1/auth';
}

export function createClientAuthConfig(overrides = {}) {
  const apiBaseUrl =
    overrides.apiBaseUrl ||
    resolveDefaultApiBaseUrl();

  return {
    apiBaseUrl: String(apiBaseUrl).replace(/\/+$/, ''),
    language: overrides.language || 'en',
    routes: { ...DEFAULT_ROUTES, ...(overrides.routes || {}) },
    theme: { ...DEFAULT_THEME, ...(overrides.theme || {}) },
    labels: {
      en: { ...DEFAULT_LABELS.en, ...(overrides.labels?.en || {}) },
      ...(overrides.labels || {}),
    },
    allowedRedirectOrigins: overrides.allowedRedirectOrigins || [],
  };
}
