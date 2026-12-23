import { buildDefaultFeatureFlags } from './features.js';

export function createDefaultConfig() {
  return {
    appName: 'Universal Auth',
    appUrl: process.env.APP_URL || 'http://localhost:3000',
    apiPrefix: '/api/v1/auth',
    tablePrefix: '',
    nodeEnv: process.env.NODE_ENV || 'development',
    trustProxy: 1,
    corsOrigins: [],
    features: buildDefaultFeatureFlags(),

    identifiers: {
      email: true,
      username: false,
      phone: true,
      allowCombinedIdentifier: true,
      uiMode: 'combined', // 'combined' | 'tabs'
    },

    registration: {
      mode: 'public', // 'public' | 'invite_only' | 'admin_only' | 'approval_required' | 'disabled'
      fieldOverrides: [],
      customFields: [],
      defaultRoleSlug: 'user',
    },

    passwordPolicy: {
      minLength: 10,
      maxLength: 128,
      requireUppercase: true,
      requireLowercase: true,
      requireNumber: true,
      requireSpecial: false,
      screenCommonPasswords: true,
    },

    tokens: {
      accessSecret: process.env.JWT_ACCESS_SECRET || '',
      previousAccessSecrets: [],
      refreshSecret: process.env.JWT_REFRESH_SECRET || '',
      issuer: process.env.JWT_ISSUER || 'universal-auth',
      audience: process.env.JWT_AUDIENCE || 'universal-auth-clients',
      accessTtlSeconds: 15 * 60,
      refreshTtlSeconds: 7 * 24 * 60 * 60,
      rememberMeTtlSeconds: 30 * 24 * 60 * 60,
      maxAbsoluteSessionSeconds: 90 * 24 * 60 * 60,
      idleTimeoutSeconds: 24 * 60 * 60,
    },

    cookies: {
      accessCookieName: 'ua_access_token',
      refreshCookieName: 'ua_refresh_token',
      csrfCookieName: 'ua_csrf_token',
      mfaPendingCookieName: 'ua_mfa_pending',
      domain: undefined,
      // Inside cross-origin iframe previews or HTTPS prod, SameSite=None + Secure is needed.
      // For plain http://localhost dev, caller can override sameSite='lax', secure=false.
      sameSite: process.env.COOKIE_SAMESITE || 'none',
      secure: process.env.COOKIE_SECURE !== 'false',
    },

    csrf: {
      enabled: true,
      headerName: 'x-csrf-token',
    },

    otp: {
      hmacSecret: process.env.OTP_HMAC_SECRET || '',
      length: 6,
      ttlSeconds: 5 * 60,
      resendCooldownSeconds: 60,
      maxAttempts: 5,
    },

    passwordReset: {
      ttlSeconds: 30 * 60,
      authorizationTtlSeconds: 10 * 60,
    },

    verification: {
      requireEmailVerification: false,
      emailMethod: 'otp', // 'otp' | 'link' | 'otp_and_link'
    },

    encryption: {
      key: process.env.ENCRYPTION_KEY || '',
    },

    lockout: {
      maxFailedAttempts: 5,
      lockoutDurationSeconds: 15 * 60,
    },

    rateLimits: {
      loginWindowMs: 15 * 60 * 1000,
      loginMax: 25,
      otpWindowMs: 15 * 60 * 1000,
      otpMax: 10,
      generalWindowMs: 60 * 1000,
      generalMax: 120,
    },

    rbac: {
      defaultRoleSlug: 'user',
      adminRoleSlugs: ['super_admin', 'admin'],
    },

    legal: {
      termsVersion: '2026-01',
      privacyVersion: '2026-01',
      marketingVersion: '2026-01',
    },

    branding: {
      name: 'Universal Auth',
      primaryColor: '#0F172A',
      accentColor: '#2563EB',
      supportEmail: 'security@example.com',
      logoUrl: '',
    },

    oauth: {
      google: {
        clientId: process.env.GOOGLE_CLIENT_ID || '',
        clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
      },
      github: {
        clientId: process.env.GITHUB_CLIENT_ID || '',
        clientSecret: process.env.GITHUB_CLIENT_SECRET || '',
      },
    },

    webauthn: {
      rpName: process.env.WEBAUTHN_RP_NAME || 'Universal Auth',
      rpID: process.env.WEBAUTHN_RP_ID || '',
      origin: process.env.WEBAUTHN_ORIGIN || '',
    },

    captcha: {
      provider: process.env.CAPTCHA_PROVIDER || 'none', // 'turnstile' | 'recaptcha' | 'test' | 'none'
      siteKey:
        process.env.CAPTCHA_SITE_KEY ||
        process.env.NEXT_PUBLIC_CAPTCHA_SITE_KEY ||
        process.env.VITE_CAPTCHA_SITE_KEY ||
        '',
      secretKey: process.env.CAPTCHA_SECRET_KEY || '',
      nodeEnv: process.env.NODE_ENV || 'development',
    },

    storage: {
      provider: process.env.STORAGE_PROVIDER || 'local',
      localUploadDir: process.env.LOCAL_UPLOAD_DIR || 'uploads/avatars',
      maxAvatarBytes: 2 * 1024 * 1024,
    },

    email: {
      provider: process.env.EMAIL_PROVIDER || 'smtp',
      host: process.env.SMTP_HOST || '',
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === 'true',
      user: process.env.SMTP_USER || '',
      pass: process.env.SMTP_PASS || '',
      fromName: process.env.SMTP_FROM_NAME || 'Universal Auth',
      fromAddress: process.env.SMTP_FROM_ADDRESS || process.env.SMTP_FROM_EMAIL || '',
      endpointUrl: process.env.EMAIL_WEBHOOK_URL || '',
      apiKey: process.env.EMAIL_WEBHOOK_API_KEY || '',
      devAccess:
        process.env.AUTH_DEV_EMAIL_ACCESS === 'true' ||
        process.env.AUTH_DEV_EMAIL_ACCESS === '1',
      devToken: process.env.AUTH_DEV_EMAIL_TOKEN || '',
    },

    multiTenancy: {
      enabled: false,
      requireTenantSelection: false,
    },

    admin: {
      enabled: true,
      requireAdminRole: true,
      enforceTenantBoundary: true,
      corsOrigins: [],
      allowedAudiences: [],
    },

    allowedRedirectOrigins: [],

    navigation: {
      autoLoginAfterRegistration: false,
      afterRegistration: '/login',
      afterEmailVerification: '/login',
      afterLogin: '/profile',
      afterLogout: '/login',
      afterPasswordReset: '/login',
    },
  };
}
