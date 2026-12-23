import { AuthError, ERROR_CODES } from './errors.js';
import { extractClientIp } from './ip.js';

export const TEST_CAPTCHA_TOKEN = 'valid-test-captcha-token';

const LOCAL_TEST_ENVS = new Set(['development', 'test']);

function normalizeEnv(value) {
  return String(value || '').trim().toLowerCase();
}

export function isLocalCaptchaTestAllowed(nodeEnv = process.env.NODE_ENV) {
  const processEnv = normalizeEnv(process.env.NODE_ENV);
  const configEnv = normalizeEnv(nodeEnv);

  if (processEnv === 'production' || configEnv === 'production') {
    return false;
  }

  if (processEnv && !LOCAL_TEST_ENVS.has(processEnv)) {
    return false;
  }

  if (configEnv && !LOCAL_TEST_ENVS.has(configEnv)) {
    return false;
  }

  return true;
}

export async function enforceCaptchaIfEnabled({
  config,
  captchaProvider,
  captchaToken,
  req,
} = {}) {
  if (!config?.features?.captcha) {
    return;
  }

  if (!captchaProvider || typeof captchaProvider.verify !== 'function') {
    throw new AuthError(
      ERROR_CODES.PROVIDER_NOT_CONFIGURED,
      'CAPTCHA provider is not configured.',
      503,
    );
  }

  const ok = await captchaProvider.verify(
    captchaToken,
    extractClientIp(req),
  );

  if (!ok) {
    throw new AuthError(
      ERROR_CODES.CAPTCHA_FAILED,
      'CAPTCHA verification failed.',
      400,
    );
  }
}

export function publicCaptchaConfig(config = {}) {
  const enabled = Boolean(config.features?.captcha);
  const provider = String(config.captcha?.provider || 'none');
  const localTest = provider === 'test' && isLocalCaptchaTestAllowed(config.nodeEnv);
  const siteKey = String(config.captcha?.siteKey || '');
  const secretKey = String(config.captcha?.secretKey || '');

  if (!enabled) {
    return {
      enabled: false,
      provider: 'none',
      siteKey: '',
      configured: true,
      required: false,
    };
  }

  if (provider === 'test') {
    return {
      enabled: true,
      provider: localTest ? 'test' : 'none',
      siteKey: '',
      configured: localTest,
      required: true,
    };
  }

  if (provider === 'turnstile' || provider === 'recaptcha') {
    return {
      enabled: true,
      provider,
      siteKey,
      configured: Boolean(siteKey && secretKey),
      required: true,
    };
  }

  return {
    enabled: true,
    provider: 'none',
    siteKey: '',
    configured: false,
    required: true,
  };
}
