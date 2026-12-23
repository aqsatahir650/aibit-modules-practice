import {
  changePasswordSchema,
  resetPasswordSchema,
  verifyPasswordResetOtpSchema,
} from '../validation/schemas.js';
import { clearAuthCookies } from '../utils/cookies.js';
import { AuthError, ERROR_CODES } from '../utils/errors.js';

export class PasswordController {
  constructor({ passwordService, config }) {
    this.passwordService = passwordService;
    this.config = config;
  }

  forgotPassword = async (req, res, next) => {
    try {
      const { identifier, email, channel = 'email', method = 'otp', captchaToken } = req.body || {};
      const result = await this.passwordService.requestPasswordReset(
        { identifier: identifier || email || '', channel, method, captchaToken },
        req,
      );
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  verifyPasswordResetOtp = async (req, res, next) => {
    try {
      const parsed = verifyPasswordResetOtpSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AuthError(ERROR_CODES.VALIDATION_ERROR, parsed.error.issues[0]?.message || 'Invalid verification input.', 400);
      }
      const result = await this.passwordService.verifyPasswordResetOtp(parsed.data, req);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  resetPassword = async (req, res, next) => {
    try {
      const parsed = resetPasswordSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AuthError(ERROR_CODES.VALIDATION_ERROR, parsed.error.issues[0]?.message || 'Invalid reset input.', 400);
      }
      const result = await this.passwordService.resetPassword(parsed.data, req);
      clearAuthCookies(res, this.config);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  changePassword = async (req, res, next) => {
    try {
      const parsed = changePasswordSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AuthError(ERROR_CODES.VALIDATION_ERROR, parsed.error.issues[0]?.message || 'Invalid password change input.', 400);
      }
      const result = await this.passwordService.changePassword(
        {
          userId: req.auth.userId,
          currentSessionId: req.auth.sessionId,
          currentPassword: parsed.data.currentPassword,
          newPassword: parsed.data.newPassword,
        },
        req,
      );
      clearAuthCookies(res, this.config);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };
}
