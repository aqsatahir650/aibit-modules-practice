import { otpSendSchema, otpVerifySchema } from '../validation/schemas.js';
import { AuthError, ERROR_CODES } from '../utils/errors.js';
import { assertOtpPurposeEnabled } from '../middleware/otpPurposeGuard.js';

export class VerificationController {
  constructor({ verificationService, otpService, config }) {
    this.verificationService = verificationService;
    this.otpService = otpService;
    this.config = config;
  }

  verifyEmail = async (req, res, next) => {
    try {
      const { challengeId, email, code, token } = req.body || {};
      const result = await this.verificationService.verifyEmail({
        challengeId,
        email,
        code: code || token,
      }, req);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  resendEmailVerification = async (req, res, next) => {
    try {
      const { email, mode = 'otp', captchaToken } = req.body || {};
      const result = await this.verificationService.resendVerificationByEmail(email, mode, req, captchaToken);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  sendGenericOtp = async (req, res, next) => {
    try {
      const parsed = otpSendSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AuthError(ERROR_CODES.VALIDATION_ERROR, parsed.error.issues[0]?.message || 'Invalid OTP request.', 400);
      }
      const { purpose, destination, captchaToken } = parsed.data;
      // Purpose-aware gating: the shared endpoint must respect the specific enabled operation.
      assertOtpPurposeEnabled(this.config, purpose);
      if (purpose === 'email_verification') {
        const result = await this.verificationService.resendVerificationByEmail(
          destination,
          'otp',
          req,
          captchaToken,
        );
        return res.json({ success: true, data: result });
      }
      throw new AuthError(ERROR_CODES.VALIDATION_ERROR, `Use dedicated endpoint for purpose "${purpose}".`, 400);
    } catch (err) {
      return next(err);
    }
  };

  verifyGenericOtp = async (req, res, next) => {
    try {
      const parsed = otpVerifySchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AuthError(ERROR_CODES.VALIDATION_ERROR, parsed.error.issues[0]?.message || 'Invalid OTP payload.', 400);
      }
      const { challengeId, channel, purpose, destination, code } = parsed.data;
      assertOtpPurposeEnabled(this.config, purpose);
      if (purpose === 'password_reset') {
        throw new AuthError(
          ERROR_CODES.VALIDATION_ERROR,
          'Use the dedicated password reset verification endpoint.',
          400,
        );
      }
      const verified = await this.otpService.verifyChallenge({
        challengeId,
        channel,
        purpose,
        destination,
        secretCode: code,
        req,
      });
      res.json({ success: true, data: { verified: true, purpose: verified.purpose } });
    } catch (err) {
      next(err);
    }
  };
}
