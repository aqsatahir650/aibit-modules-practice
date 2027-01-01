import { loginSchema } from '../validation/schemas.js';
import { setAuthCookies, clearAuthCookies, issueCsrfToken, buildCookieOptions } from '../utils/cookies.js';
import { AuthError, ERROR_CODES } from '../utils/errors.js';

export class AuthController {
  constructor({ authService, tokenService, mfaService, sessionRepo, config }) {
    this.authService = authService;
    this.tokenService = tokenService;
    this.mfaService = mfaService;
    this.sessionRepo = sessionRepo;
    this.config = config;
  }

  initCsrf = (req, res) => {
    const existing = req.cookies?.[this.config.cookies.csrfCookieName];
    const token = existing || issueCsrfToken(res, this.config);
    res.json({ success: true, data: { csrfToken: token } });
  };

  register = async (req, res, next) => {
    try {
      const result = await this.authService.register(req.body, req);
      if (result.session) {
        setAuthCookies(res, this.config, result.session);
      }
      res.status(201).json({
        success: true,
        data: {
          user: result.user,
          requiresEmailVerification: result.requiresEmailVerification,
          requiresApproval: result.requiresApproval,
          authenticated: Boolean(result.session),
          verification: result.verification,
          emailDelivery: result.emailDelivery || null,
          recovered: Boolean(result.recovered),
        },
      });
    } catch (err) {
      next(err);
    }
  };

  login = async (req, res, next) => {
    try {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AuthError(ERROR_CODES.VALIDATION_ERROR, parsed.error.issues[0]?.message || 'Invalid login input.', 400);
      }
      const result = await this.authService.loginWithPassword(parsed.data, req);

      if (result.mfaRequired) {
        const pendingToken = await this.mfaService.issueMfaPendingToken({
          userId: result.userId,
          rememberMe: result.rememberMe,
          method: 'password',
        });
        res.cookie(
          this.config.cookies.mfaPendingCookieName,
          pendingToken,
          buildCookieOptions(this.config, { maxAge: 5 * 60 * 1000 }),
        );
        return res.json({
          success: true,
          data: { mfaRequired: true },
        });
      }

      setAuthCookies(res, this.config, result.session);
      return res.json({
        success: true,
        data: {
          mfaRequired: false,
          user: result.user,
        },
      });
    } catch (err) {
      return next(err);
    }
  };

  refresh = async (req, res, next) => {
    try {
      const rawRefresh = req.cookies?.[this.config.cookies.refreshCookieName];
      const rotated = await this.tokenService.rotateRefreshToken(rawRefresh, req);
      const csrfToken = req.cookies?.[this.config.cookies.csrfCookieName] || issueCsrfToken(res, this.config);
      setAuthCookies(res, this.config, { ...rotated, csrfToken });
      res.json({ success: true, data: { refreshed: true } });
    } catch (err) {
      clearAuthCookies(res, this.config);
      next(err);
    }
  };

  logout = async (req, res, next) => {
    try {
      if (req.auth?.sessionId && req.auth?.userId) {
        await this.sessionRepo.revokeSession(req.auth.sessionId, req.auth.userId, 'user_logout');
      }
      clearAuthCookies(res, this.config);
      res.json({ success: true, data: { loggedOut: true } });
    } catch (err) {
      next(err);
    }
  };

  me = async (req, res, next) => {
    try {
      const user = await this.authService.formatPublicUser(req.auth.user);
      res.json({
        success: true,
        data: {
          user,
          sessionId: req.auth.sessionId,
          activeTenantId: req.auth.tenantId,
        },
      });
    } catch (err) {
      next(err);
    }
  };

  requestPasswordlessOtp = async (req, res, next) => {
    try {
      const { channel, destination, captchaToken } = req.body || {};
      const result = await this.authService.requestPasswordlessOtp({ channel, destination, captchaToken }, req);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  verifyPasswordlessOtp = async (req, res, next) => {
    try {
      const { challengeId, channel, destination, code, rememberMe } = req.body || {};
      const result = await this.authService.verifyPasswordlessOtp({ challengeId, channel, destination, code, rememberMe }, req);
      if (result.mfaRequired) {
        const pendingToken = await this.mfaService.issueMfaPendingToken({
          userId: result.userId,
          rememberMe: result.rememberMe,
          method: 'otp',
        });
        res.cookie(
          this.config.cookies.mfaPendingCookieName,
          pendingToken,
          buildCookieOptions(this.config, { maxAge: 5 * 60 * 1000 }),
        );
        return res.json({ success: true, data: { mfaRequired: true } });
      }
      setAuthCookies(res, this.config, result.session);
      return res.json({ success: true, data: { mfaRequired: false, user: result.user } });
    } catch (err) {
      return next(err);
    }
  };

  requestMagicLink = async (req, res, next) => {
    try {
      const result = await this.authService.requestMagicLink({
        email: req.body?.email,
        captchaToken: req.body?.captchaToken,
      }, req);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  verifyMagicLink = async (req, res, next) => {
    try {
      const { challengeId, token, rememberMe } = req.body || {};
      const result = await this.authService.verifyMagicLink({ challengeId, token, rememberMe }, req);
      if (result.mfaRequired) {
        const pendingToken = await this.mfaService.issueMfaPendingToken({
          userId: result.userId,
          rememberMe: result.rememberMe,
          method: 'magic_link',
        });
        res.cookie(
          this.config.cookies.mfaPendingCookieName,
          pendingToken,
          buildCookieOptions(this.config, { maxAge: 5 * 60 * 1000 }),
        );
        return res.json({ success: true, data: { mfaRequired: true } });
      }
      setAuthCookies(res, this.config, result.session);
      return res.json({ success: true, data: { mfaRequired: false, user: result.user } });
    } catch (err) {
      return next(err);
    }
  };
}
