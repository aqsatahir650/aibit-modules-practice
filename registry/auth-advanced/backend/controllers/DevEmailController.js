import { AuthError, ERROR_CODES } from '../utils/errors.js';
import {
  assertAuthorizedDevEmailRequest,
  isLocalDevelopmentEmailInspectionAllowed,
} from '../utils/devEmailAccess.js';

export class DevEmailController {
  constructor({ emailProvider, config }) {
    this.emailProvider = emailProvider;
    this.config = config;
  }

  #assertDevTestProvider(req) {
    if (!isLocalDevelopmentEmailInspectionAllowed(this.config)) {
      throw new AuthError(ERROR_CODES.NOT_FOUND, 'Not found.', 404);
    }
    if (this.config.email?.provider !== 'test') {
      throw new AuthError(
        ERROR_CODES.PROVIDER_NOT_CONFIGURED,
        'Development email outbox is only available when EMAIL_PROVIDER=test.',
        404,
      );
    }
    if (typeof this.emailProvider?.getOutbox !== 'function') {
      throw new AuthError(ERROR_CODES.PROVIDER_NOT_CONFIGURED, 'Test email outbox is unavailable.', 404);
    }

    try {
      assertAuthorizedDevEmailRequest(this.config, req);
    } catch (err) {
      if (err.statusCode === 401) {
        throw new AuthError(ERROR_CODES.UNAUTHORIZED, err.message, 401);
      }
      throw new AuthError(ERROR_CODES.NOT_FOUND, 'Not found.', 404);
    }
  }

  listOutbox = async (req, res, next) => {
    try {
      this.#assertDevTestProvider(req);
      const to = typeof req.query?.to === 'string' ? req.query.to : null;
      const limit = req.query?.limit;
      const messages = this.emailProvider.getOutbox({ to, limit });
      res.json({
        success: true,
        data: {
          provider: 'test',
          developmentOnly: true,
          count: messages.length,
          messages,
        },
      });
    } catch (err) {
      next(err);
    }
  };

  latestOtp = async (req, res, next) => {
    try {
      this.#assertDevTestProvider(req);
      const to = typeof req.query?.to === 'string' ? req.query.to : null;
      if (!to) {
        throw new AuthError(ERROR_CODES.VALIDATION_ERROR, 'Query parameter "to" (email) is required.', 400);
      }
      const [latest] = this.emailProvider.getOutbox({ to, limit: 1 });
      if (!latest?.otp) {
        throw new AuthError(ERROR_CODES.NOT_FOUND, 'No development OTP found for that email address.', 404);
      }
      res.json({
        success: true,
        data: {
          provider: 'test',
          developmentOnly: true,
          to: latest.to,
          otp: latest.otp,
          subject: latest.subject,
          purpose: latest.purpose,
          sentAt: latest.sentAt,
          messageId: latest.id,
        },
      });
    } catch (err) {
      next(err);
    }
  };
}
