import crypto from 'node:crypto';
import { createDefaultConfig } from './defaults.js';
import { FEATURE_DEFINITIONS, validateFeatureConfiguration } from './features.js';
import { isLocalCaptchaTestAllowed } from '../utils/captcha.js';
import { resolveNavigationConfig } from '../utils/navigation.js';

const TABLE_PREFIX_REGEX = /^[a-zA-Z0-9_]{0,20}$/;

function deepMerge(target, source) {
  const output = { ...target };
  if (!source || typeof source !== 'object') return output;
  for (const [key, value] of Object.entries(source)) {
    if (
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      target[key] &&
      typeof target[key] === 'object' &&
      !Array.isArray(target[key])
    ) {
      output[key] = deepMerge(target[key], value);
    } else if (value !== undefined) {
      output[key] = value;
    }
  }
  return output;
}

/**
 * Validates provider configuration ONLY for features that are currently enabled.
 * Disabled features never require provider credentials.
 */
export function validateEnabledProviderRequirements(config) {
  const features = config.features || {};
  const isProd = config.nodeEnv === 'production';
  const issues = [];
  const warnings = [];

  const enabledEmailFeatures = Object.keys(FEATURE_DEFINITIONS).filter(
    (id) => features[id] && FEATURE_DEFINITIONS[id].providerRequirements?.includes('email'),
  );

  // Enforce production ban on test adapters whenever configured
  if (isProd) {
    if (config.email?.provider === 'test') {
      issues.push({
        featureId: enabledEmailFeatures[0] || 'email-otp',
        provider: 'email',
        missingEnvVars: ['EMAIL_PROVIDER'],
        message: 'EMAIL_PROVIDER="test" is prohibited in production.',
        guidance: 'Set EMAIL_PROVIDER="smtp" (with SMTP_HOST and SMTP_FROM_ADDRESS or SMTP_FROM_EMAIL) or EMAIL_PROVIDER="webhook".',
      });
    }
    if (config.captcha?.provider === 'test') {
      issues.push({
        featureId: 'captcha',
        provider: 'captcha',
        missingEnvVars: ['CAPTCHA_PROVIDER'],
        message: 'CAPTCHA_PROVIDER="test" is prohibited in production.',
        guidance: 'Set CAPTCHA_PROVIDER="turnstile" or "recaptcha", or disable the captcha feature in createAuthModule({ config: { features } }).',
      });
    }
  }

  // Validate Email Provider if any email feature is enabled
  if (enabledEmailFeatures.length > 0) {
    const mode = config.email?.provider || 'smtp';
    if (mode === 'test') {
      if (!isProd) {
        warnings.push(
          `Development test email adapter active for [${enabledEmailFeatures.join(', ')}] (EMAIL_PROVIDER=test). Messages are captured in-memory only.`,
        );
      }
    } else if (mode === 'webhook') {
      const missing = [];
      if (!config.email?.endpointUrl) missing.push('EMAIL_WEBHOOK_URL');
      if (!config.email?.apiKey) missing.push('EMAIL_WEBHOOK_API_KEY');
      if (!config.email?.fromAddress) missing.push('SMTP_FROM_ADDRESS');
      if (missing.length > 0) {
        issues.push({
          featureId: enabledEmailFeatures.join(', '),
          provider: 'email:webhook',
          missingEnvVars: missing,
          message: `Webhook email provider is missing required environment variables: ${missing.join(', ')}.`,
          guidance: `Configure ${missing.join(', ')} in .env, use EMAIL_PROVIDER="test" for local development testing, or disable email features (${enabledEmailFeatures.join(', ')}).`,
        });
      }
    } else if (mode === 'smtp') {
      const missing = [];
      if (!config.email?.host) missing.push('SMTP_HOST');
      if (!config.email?.fromAddress) missing.push('SMTP_FROM_ADDRESS');
      if (missing.length > 0) {
        issues.push({
          featureId: enabledEmailFeatures.join(', '),
          provider: 'email:smtp',
          missingEnvVars: missing,
          message: `SMTP email provider is missing required environment variables: ${missing.join(', ')}.`,
          guidance: `Set SMTP_HOST and SMTP_FROM_ADDRESS or SMTP_FROM_EMAIL in .env for real email delivery, or set EMAIL_PROVIDER="test" for local dev/automated tests (forbidden in production).`,
        });
      }
    } else {
      issues.push({
        featureId: enabledEmailFeatures.join(', '),
        provider: 'email',
        missingEnvVars: ['EMAIL_PROVIDER'],
        message: `Unsupported EMAIL_PROVIDER="${mode}". Expected "smtp", "webhook", or dev-only "test".`,
        guidance: 'Configure EMAIL_PROVIDER="smtp", "webhook", or dev-only "test".',
      });
    }
  }

  // Google/GitHub OAuth: feature-enabled without credentials is a soft warning only.
  // UI shows disabled social buttons; other auth features must keep working.
  if (features['google-login']) {
    const missing = [];
    if (!config.oauth?.google?.clientId) missing.push('GOOGLE_CLIENT_ID');
    if (!config.oauth?.google?.clientSecret) missing.push('GOOGLE_CLIENT_SECRET');
    if (missing.length > 0) {
      warnings.push(
        `Google OAuth feature is enabled but not configured (missing ${missing.join(', ')}). ` +
          `Buttons remain visible but disabled until credentials are set. ` +
          `Callback URL: ${config.appUrl}${config.apiPrefix}/oauth/google/callback`,
      );
    }
  }

  if (features['github-login']) {
    const missing = [];
    if (!config.oauth?.github?.clientId) missing.push('GITHUB_CLIENT_ID');
    if (!config.oauth?.github?.clientSecret) missing.push('GITHUB_CLIENT_SECRET');
    if (missing.length > 0) {
      warnings.push(
        `GitHub OAuth feature is enabled but not configured (missing ${missing.join(', ')}). ` +
          `Buttons remain visible but disabled until credentials are set. ` +
          `Callback URL: ${config.appUrl}${config.apiPrefix}/oauth/github/callback`,
      );
    }
  }

  // Validate CAPTCHA ONLY when captcha feature is enabled
  if (features.captcha) {
    const mode = config.captcha?.provider || 'none';
    if (mode === 'test') {
      if (!isLocalCaptchaTestAllowed(config.nodeEnv)) {
        issues.push({
          featureId: 'captcha',
          provider: 'captcha',
          missingEnvVars: ['CAPTCHA_PROVIDER'],
          message: 'CAPTCHA_PROVIDER="test" is restricted to local development and testing.',
          guidance: 'Set CAPTCHA_PROVIDER="turnstile" or "recaptcha", or disable the captcha feature.',
        });
      } else if (!isProd) {
        warnings.push('Development test CAPTCHA adapter active (CAPTCHA_PROVIDER=test).');
      }
    } else if (mode === 'turnstile' || mode === 'recaptcha') {
      const missing = [];
      if (!config.captcha?.secretKey) missing.push('CAPTCHA_SECRET_KEY');
      if (missing.length > 0) {
        issues.push({
          featureId: 'captcha',
          provider: `captcha:${mode}`,
          missingEnvVars: missing,
          message: `CAPTCHA provider "${mode}" is missing CAPTCHA_SECRET_KEY.`,
          guidance: 'Set CAPTCHA_SECRET_KEY (and CAPTCHA_SITE_KEY / NEXT_PUBLIC_CAPTCHA_SITE_KEY for the UI), or disable the captcha feature in createAuthModule config.features.',
        });
      }
    } else {
      issues.push({
        featureId: 'captcha',
        provider: 'captcha',
        missingEnvVars: ['CAPTCHA_PROVIDER', 'CAPTCHA_SECRET_KEY'],
        message: `Feature "captcha" is enabled, but CAPTCHA_PROVIDER="${mode}" is not configured.`,
        guidance: 'Set CAPTCHA_PROVIDER="turnstile" or "recaptcha" with CAPTCHA_SECRET_KEY (or "test" in dev), or disable the captcha feature in createAuthModule config.features.',
      });
    }
  }

  return {
    valid: issues.length === 0,
    issues,
    warnings,
  };
}

/**
 * Full startup environment validation for standalone server startup, CI checks, and CLI diagnostics.
 * Checks raw secret env presence (without auto-generating fallbacks), MySQL config, and enabled providers.
 */
export function validateStartupEnvironment(envConfig) {
  const defaults = createDefaultConfig();
  const merged = deepMerge(defaults, envConfig?.auth || {});
  const featureCheck = validateFeatureConfiguration(merged.features);
  if (!featureCheck.valid) {
    return {
      valid: false,
      isProd: merged.nodeEnv === 'production',
      secretIssues: [],
      databaseIssues: [],
      providerIssues: [],
      featureErrors: featureCheck.errors,
      warnings: [],
      allIssues: featureCheck.errors.map((message) => ({ category: 'features', message, guidance: '' })),
    };
  }
  merged.features = featureCheck.features;
  merged.appUrl = String(merged.appUrl || 'http://localhost:3000').replace(/\/+$/, '');

  const secretIssues = [];
  const databaseIssues = [];
  const rawTokens = envConfig?.auth?.tokens || {};
  const rawOtp = envConfig?.auth?.otp || {};
  const rawEnc = envConfig?.auth?.encryption || {};
  const rawDb = envConfig?.database || {};

  const checkSecret = (val, envVar, minLen = 32) => {
    if (!val || String(val).trim().length < minLen) {
      secretIssues.push({
        category: 'secrets',
        envVar,
        message: `Missing or short cryptographic secret: ${envVar} (minimum ${minLen} characters required).`,
        guidance: 'Run "npm run generate:secrets" inside universal-auth/server to generate independent keys safely.',
      });
    }
  };

  checkSecret(rawTokens.accessSecret, 'JWT_ACCESS_SECRET');
  checkSecret(rawTokens.refreshSecret, 'JWT_REFRESH_SECRET');
  checkSecret(rawOtp.hmacSecret, 'OTP_HMAC_SECRET');
  if (merged.features['two-factor-authentication']) {
    checkSecret(rawEnc.key, 'ENCRYPTION_KEY');
  }

  if (!rawDb.host || !rawDb.database || !rawDb.user) {
    const missingDb = [
      !rawDb.host && 'MYSQL_HOST',
      !rawDb.database && 'MYSQL_DATABASE',
      !rawDb.user && 'MYSQL_USER',
    ].filter(Boolean);
    databaseIssues.push({
      category: 'database',
      missingEnvVars: missingDb,
      message: `MySQL configuration is incomplete (missing: ${missingDb.join(', ')}).`,
      guidance:
        'Configure MYSQL_HOST=127.0.0.1, MYSQL_PORT=3306, MYSQL_DATABASE=advanced_auth_test, MYSQL_USER=root in .env and run "npm run migrate".',
    });
  }

  const providerCheck = validateEnabledProviderRequirements(merged);
  const providerIssues = providerCheck.issues.map((item) => ({ category: 'providers', ...item }));
  const allIssues = [...secretIssues, ...databaseIssues, ...providerIssues];

  return {
    valid: allIssues.length === 0,
    isProd: merged.nodeEnv === 'production',
    featureErrors: [],
    secretIssues,
    databaseIssues,
    providerIssues,
    warnings: providerCheck.warnings,
    allIssues,
  };
}

export function resolveAndValidateConfig(userConfig = {}) {
  const defaults = createDefaultConfig();
  const config = deepMerge(defaults, userConfig);
  const isProd = config.nodeEnv === 'production';

  const featureCheck = validateFeatureConfiguration(config.features);
  if (!featureCheck.valid) {
    throw new Error(`Invalid feature configuration:\n- ${featureCheck.errors.join('\n- ')}`);
  }
  config.features = featureCheck.features;

  if (!TABLE_PREFIX_REGEX.test(config.tablePrefix || '')) {
    throw new Error('Invalid tablePrefix: must match /^[a-zA-Z0-9_]{0,20}$/.');
  }

  // Enforce safe security boundaries
  if (config.tokens.accessTtlSeconds < 60 || config.tokens.accessTtlSeconds > 3600) {
    throw new Error('tokens.accessTtlSeconds must be between 60 and 3600 seconds.');
  }
  if (config.tokens.rememberMeTtlSeconds > config.tokens.maxAbsoluteSessionSeconds) {
    throw new Error('tokens.rememberMeTtlSeconds cannot exceed tokens.maxAbsoluteSessionSeconds.');
  }
  if (config.passwordPolicy.minLength < 8 || config.passwordPolicy.maxLength > 512) {
    throw new Error('passwordPolicy bounds invalid: minLength >= 8 and maxLength <= 512 required.');
  }
  if (config.otp.length < 4 || config.otp.length > 10) {
    throw new Error('otp.length must be between 4 and 10 digits.');
  }

  // Mandatory CSRF cannot be bypassed in production
  if (isProd && config.csrf.enabled === false) {
    throw new Error('CSRF protection cannot be disabled in production.');
  }

  // Strictly forbid development test adapters in production
  if (isProd && config.email?.provider === 'test') {
    throw new Error('EMAIL_PROVIDER="test" is prohibited in production.');
  }
  if (config.captcha?.provider === 'test' && !isLocalCaptchaTestAllowed(config.nodeEnv)) {
    throw new Error('CAPTCHA_PROVIDER="test" is restricted to local development and testing.');
  }

  // Validate secrets: fail securely in production when missing or weak; generate ephemeral in dev only
  const ensureSecret = (val, envName, minLen = 32) => {
    if (val && val.length >= minLen) return val;
    if (isProd) {
      throw new Error(`Missing or weak production secret: ${envName} must be at least ${minLen} characters.`);
    }
    return crypto.randomBytes(32).toString('hex');
  };

  config.tokens.accessSecret = ensureSecret(config.tokens.accessSecret, 'JWT_ACCESS_SECRET');
  config.tokens.refreshSecret = ensureSecret(config.tokens.refreshSecret, 'JWT_REFRESH_SECRET');
  config.otp.hmacSecret = ensureSecret(config.otp.hmacSecret, 'OTP_HMAC_SECRET');

  if (config.features['two-factor-authentication']) {
    if (!config.encryption.key || config.encryption.key.length < 32) {
      if (isProd) {
        throw new Error('Missing ENCRYPTION_KEY (at least 32 chars/64 hex) required for two-factor-authentication.');
      }
      config.encryption.key = crypto.randomBytes(32).toString('hex');
    }
  }

  // Normalize APP_URL and derive WebAuthn defaults safely
  config.appUrl = String(config.appUrl || 'http://localhost:3000').replace(/\/+$/, '');
  try {
    const parsedAppUrl = new URL(config.appUrl);
    if (!config.webauthn.origin) config.webauthn.origin = parsedAppUrl.origin;
    if (!config.webauthn.rpID) config.webauthn.rpID = parsedAppUrl.hostname;
    if (!config.corsOrigins || config.corsOrigins.length === 0) {
      config.corsOrigins = [parsedAppUrl.origin];
    }
  } catch {
    throw new Error(`Invalid appUrl configuration: ${config.appUrl}`);
  }

  // Never allow wildcard CORS with credentials
  if (config.corsOrigins.includes('*')) {
    throw new Error('Wildcard "*" is forbidden in corsOrigins when credentialed requests are enabled.');
  }

  // Optional strict provider check when requested explicitly
  if (userConfig.strictProviderValidation) {
    const providerReport = validateEnabledProviderRequirements(config);
    if (!providerReport.valid) {
      const details = providerReport.issues
        .map((issue) => `- [${issue.featureId}] ${issue.message}\n  Guidance: ${issue.guidance}`)
        .join('\n');
      throw new Error(`Enabled authentication provider configuration is incomplete:\n${details}`);
    }
  }

  // Sync multiTenancy feature flag with config object
  config.multiTenancy.enabled = Boolean(config.features['multi-tenancy']);

  // Keep public /config identifiers aligned with feature selections so the UI
  // cannot advertise email/username/phone login when those features are off.
  config.identifiers = {
    ...config.identifiers,
    email: Boolean(config.features['email-login']),
    username: Boolean(config.features['username-login']),
    phone: Boolean(config.features['phone-login']),
  };

  config.navigation = resolveNavigationConfig(config);

  return config;
}
