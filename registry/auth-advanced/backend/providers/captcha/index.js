import { AuthError, ERROR_CODES } from '../../utils/errors.js';

export class CaptchaProvider {
  async verify(_token, _remoteIp) {
    throw new AuthError(ERROR_CODES.PROVIDER_NOT_CONFIGURED, 'CAPTCHA provider is not configured.', 503);
  }
}

export class TurnstileCaptchaProvider extends CaptchaProvider {
  constructor(secretKey) {
    super();
    this.secretKey = secretKey;
  }

  async verify(token, remoteIp) {
    if (!this.secretKey) {
      throw new AuthError(ERROR_CODES.PROVIDER_NOT_CONFIGURED, 'Turnstile secret key not configured.', 503);
    }
    if (!token) return false;
    const resp = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        secret: this.secretKey,
        response: token,
        ...(remoteIp ? { remoteip: remoteIp } : {}),
      }),
    });
    const data = await resp.json().catch(() => ({}));
    return Boolean(data.success);
  }
}

export class RecaptchaProvider extends CaptchaProvider {
  constructor(secretKey) {
    super();
    this.secretKey = secretKey;
  }

  async verify(token, remoteIp) {
    if (!this.secretKey) {
      throw new AuthError(ERROR_CODES.PROVIDER_NOT_CONFIGURED, 'reCAPTCHA secret key not configured.', 503);
    }
    if (!token) return false;
    const resp = await fetch('https://www.google.com/recaptcha/api/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        secret: this.secretKey,
        response: token,
        ...(remoteIp ? { remoteip: remoteIp } : {}),
      }),
    });
    const data = await resp.json().catch(() => ({}));
    return Boolean(data.success);
  }
}

export class TestCaptchaProvider extends CaptchaProvider {
  constructor() {
    super();
    if (process.env.NODE_ENV === 'production') {
      throw new Error('TestCaptchaProvider must never be enabled in production.');
    }
  }

  async verify(token) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('TestCaptchaProvider forbidden in production.');
    }
    return token === 'valid-test-captcha-token';
  }
}

export function createCaptchaProvider(captchaConfig = {}) {
  if (captchaConfig.provider === 'turnstile') return new TurnstileCaptchaProvider(captchaConfig.secretKey);
  if (captchaConfig.provider === 'recaptcha') return new RecaptchaProvider(captchaConfig.secretKey);
  if (captchaConfig.provider === 'test') return new TestCaptchaProvider();
  return new CaptchaProvider();
}
