import { AuthError, ERROR_CODES } from '../utils/errors.js';

/**
 * Purpose -> feature requirements for the shared generic `/otp/*` endpoints.
 *
 * - `all`: every listed feature must be enabled.
 * - `any`: at least one listed feature must be enabled (when present).
 *
 * The generic endpoints themselves are owned by `email-otp` (enforced at the route
 * with `feat('email-otp')`), so `email-otp` is listed here as well. That keeps the
 * controller safe when it is mounted without the route guard.
 *
 * The dedicated endpoints (`/verify-email`, `/verify-email/resend`, `/forgot-password`,
 * `/reset-password`, `/login/otp/*`, `/login/magic-link/*`, ...) keep their own feature
 * guards and are NOT affected by these rules, so legitimate email verification and
 * password recovery keep working when only the generic OTP service is switched off.
 */
export const OTP_PURPOSE_FEATURE_RULES = Object.freeze({
  email_verification: Object.freeze({ all: ['email-verification', 'email-otp'] }),
  password_reset: Object.freeze({ all: ['email-otp'], any: ['forgot-password', 'reset-password'] }),
  passwordless_login: Object.freeze({ all: ['passwordless-login', 'email-otp'] }),
  magic_link_login: Object.freeze({ all: ['magic-link-login', 'email-otp'] }),
  change_email: Object.freeze({ all: ['change-email', 'email-otp'] }),
  mfa_challenge: Object.freeze({ all: ['two-factor-authentication', 'email-otp'] }),
});

/**
 * Throws FEATURE_DISABLED (404) unless the features required for `purpose` are enabled.
 * Throws VALIDATION_ERROR (400) for purposes the generic endpoints do not know about.
 */
export function assertOtpPurposeEnabled(config, purpose) {
  const rule = OTP_PURPOSE_FEATURE_RULES[purpose];
  if (!rule) {
    throw new AuthError(ERROR_CODES.VALIDATION_ERROR, `Unsupported OTP purpose "${String(purpose)}".`, 400);
  }
  const enabled = (id) => Boolean(config?.features?.[id]);
  const missingAll = (rule.all || []).filter((id) => !enabled(id));
  const anyOk = !rule.any || rule.any.some(enabled);
  if (missingAll.length > 0 || !anyOk) {
    const required = [
      ...(rule.all || []),
      ...(rule.any ? [`one of: ${rule.any.join(', ')}`] : []),
    ].join(', ');
    throw new AuthError(
      ERROR_CODES.FEATURE_DISABLED,
      `OTP purpose "${purpose}" is disabled by configuration (requires ${required}).`,
      404,
    );
  }
}

/**
 * Route middleware: when the request body names a purpose, enforce its feature rule
 * before any further processing. Bodies without a purpose fall through so the
 * controller's schema validation can respond with a proper 400.
 */
export function requireOtpPurposeFeature(config) {
  return (req, _res, next) => {
    const purpose = req.body?.purpose;
    if (typeof purpose !== 'string' || purpose.length === 0) {
      return next();
    }
    try {
      assertOtpPurposeEnabled(config, purpose);
      return next();
    } catch (err) {
      return next(err);
    }
  };
}
