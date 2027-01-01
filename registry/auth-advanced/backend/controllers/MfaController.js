import { setAuthCookies, buildCookieOptions } from '../utils/cookies.js';
import { AuthError, ERROR_CODES } from '../utils/errors.js';

export class MfaController {
  constructor({ mfaService, authService, tokenService, userRepo, auditRepo, config }) {
    this.mfaService = mfaService;
    this.authService = authService;
    this.tokenService = tokenService;
    this.userRepo = userRepo;
    this.auditRepo = auditRepo;
    this.config = config;
  }

  status = async (req, res, next) => {
    try {
      const status = await this.mfaService.getStatus(req.auth.userId);
      res.json({ success: true, data: status });
    } catch (err) {
      next(err);
    }
  };

  setupTotp = async (req, res, next) => {
    try {
      const result = await this.mfaService.beginTotpSetup(req.auth.userId);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  verifySetupTotp = async (req, res, next) => {
    try {
      const { code } = req.body || {};
      const result = await this.mfaService.confirmTotpSetup(req.auth.userId, code);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  verifyChallenge = async (req, res, next) => {
    try {
      const pendingToken = req.cookies?.[this.config.cookies.mfaPendingCookieName];
      if (!pendingToken) {
        throw new AuthError(ERROR_CODES.MFA_INVALID, 'No active MFA challenge session.', 401);
      }
      const pending = await this.mfaService.verifyMfaPendingToken(pendingToken);
      const { code, recoveryCode } = req.body || {};
      await this.mfaService.verifyTotpOrRecovery(pending.userId, { code, recoveryCode });

      const user = await this.userRepo.findById(pending.userId);
      if (!user || user.account_status !== 'active') {
        throw new AuthError(ERROR_CODES.UNAUTHORIZED, 'Account is not active.', 401);
      }

      const session = await this.tokenService.issueNewSession({
        userId: user.id,
        rememberMe: pending.rememberMe,
        req,
      });

      res.clearCookie(this.config.cookies.mfaPendingCookieName, buildCookieOptions(this.config));
      setAuthCookies(res, this.config, session);
      await this.auditRepo.logEvent({
        userId: user.id,
        eventType: 'auth.mfa_login_completed',
        metadata: { sessionId: session.sessionId },
      });

      res.json({
        success: true,
        data: { user: await this.authService.formatPublicUser(user) },
      });
    } catch (err) {
      next(err);
    }
  };

  regenerateRecoveryCodes = async (req, res, next) => {
    try {
      const { currentPassword } = req.body || {};
      const result = await this.mfaService.regenerateRecoveryCodes(req.auth.userId, currentPassword);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  disableMfa = async (req, res, next) => {
    try {
      const { currentPassword, code } = req.body || {};
      const result = await this.mfaService.disableMfa(req.auth.userId, { currentPassword, code });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };
}
