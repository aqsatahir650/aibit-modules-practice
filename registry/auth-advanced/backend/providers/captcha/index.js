import { AuthError, ERROR_CODES } from '../../utils/errors.js';
import {
  TEST_CAPTCHA_TOKEN,
  isLocalCaptchaTestAllowed,
} from '../../utils/captcha.js';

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
  constructor(nodeEnv = process.env.NODE_ENV) {
    super();
    this.nodeEnv = nodeEnv;
    if (!isLocalCaptchaTestAllowed(nodeEnv)) {
      throw new Error('TestCaptchaProvider is restricted to local development and testing.');
    }
  }

  async verify(token) {
    if (!isLocalCaptchaTestAllowed(this.nodeEnv)) {
      throw new Error('TestCaptchaProvider forbidden outside local development and testing.');
    }
    return token === TEST_CAPTCHA_TOKEN;
  }
}

export function createCaptchaProvider(captchaConfig = {}) {
  if (captchaConfig.provider === 'turnstile') return new TurnstileCaptchaProvider(captchaConfig.secretKey);
  if (captchaConfig.provider === 'recaptcha') return new RecaptchaProvider(captchaConfig.secretKey);
  if (captchaConfig.provider === 'test') return new TestCaptchaProvider(captchaConfig.nodeEnv);
  return new CaptchaProvider();
}
