import { renderEmailTemplate } from '../templates/emailTemplates.js';
import { normalizeEmail, isValidEmail } from '../utils/identifiers.js';
import { AuthError, ERROR_CODES } from '../utils/errors.js';
import { enforceCaptchaIfEnabled } from '../utils/captcha.js';

export class VerificationService {
  constructor({ userRepo, otpService, emailProvider, captchaProvider, auditRepo, config }) {
    this.userRepo = userRepo;
    this.otpService = otpService;
    this.emailProvider = emailProvider;
    this.captchaProvider = captchaProvider;
    this.auditRepo = auditRepo;
    this.config = config;
  }

  async sendEmailVerification(user, mode = 'otp', req = null) {
    if (!user?.email) {
      throw new AuthError(ERROR_CODES.VALIDATION_ERROR, 'User does not have an email address.', 400);
    }
    if (!this.emailProvider?.isConfigured()) {
      throw new AuthError(
        ERROR_CODES.PROVIDER_NOT_CONFIGURED,
        'Email provider is not configured. Cannot send verification email.',
        503,
      );
    }

    const challenge = await this.otpService.createChallenge({
      userId: user.id,
      channel: 'email',
      purpose: 'email_verification',
      destination: user.email_normalized || normalizeEmail(user.email),
      mode,
      req,
    });

    const recipientName = user.first_name || user.full_name || user.email;
    if (mode === 'link') {
      const actionUrl = `${this.config.appUrl}/verify-email?challengeId=${encodeURIComponent(challenge.challengeId)}&token=${encodeURIComponent(challenge.secret)}`;
      const tpl = renderEmailTemplate(
        'email-verification-link',
        { recipientName, actionUrl },
        this.config.branding,
      );
      await this.emailProvider.send({ to: user.email, ...tpl, purpose: 'email_verification' });
    } else {
      const tpl = renderEmailTemplate(
        'email-verification-otp',
        {
          recipientName,
          otp: challenge.secret,
          expiresMinutes: Math.round(challenge.expiresInSeconds / 60),
        },
        this.config.branding,
      );
      await this.emailProvider.send({ to: user.email, ...tpl, purpose: 'email_verification', otp: challenge.secret });
    }

    return {
      challengeId: challenge.challengeId,
      expiresInSeconds: challenge.expiresInSeconds,
      resendAvailableSeconds: challenge.resendAvailableSeconds,
    };
  }

  async verifyEmail({ challengeId, email, code }, req = null) {
    const dest = email ? normalizeEmail(email) : null;
    const verified = await this.otpService.verifyChallenge({
      challengeId,
      channel: 'email',
      purpose: 'email_verification',
      destination: dest,
      secretCode: code,
      req,
    });

    if (verified.user_id) {
      await this.userRepo.markEmailVerified(verified.user_id);
      await this.auditRepo.logEvent({
        userId: verified.user_id,
        eventType: 'auth.email_verified',
      });
    }
    return { verified: true, userId: verified.user_id };
  }

  async resendVerificationByEmail(email, mode = 'otp', req = null, captchaToken = null) {
    await enforceCaptchaIfEnabled({
      config: this.config,
      captchaProvider: this.captchaProvider,
      captchaToken: captchaToken || req?.body?.captchaToken,
      req,
    });
    if (!isValidEmail(email)) {
      throw new AuthError(ERROR_CODES.VALIDATION_ERROR, 'Valid email address is required.', 400);
    }
    const norm = normalizeEmail(email);
    const user = await this.userRepo.findByIdentifier('email', norm);
    // Generic response if user does not exist or already verified to prevent enumeration
    if (!user || user.email_verified_at) {
      return { sent: true };
    }
    const info = await this.sendEmailVerification(user, mode, req);
    return { sent: true, ...info };
  }
}
