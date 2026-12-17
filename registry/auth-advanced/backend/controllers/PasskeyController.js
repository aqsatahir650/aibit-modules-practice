import { setAuthCookies, buildCookieOptions } from '../utils/cookies.js';

export class PasskeyController {
  constructor({ passkeyService, mfaService, config }) {
    this.passkeyService = passkeyService;
    this.mfaService = mfaService;
    this.config = config;
  }

  list = async (req, res, next) => {
    try {
      const passkeys = await this.passkeyService.listPasskeys(req.auth.userId);
      res.json({ success: true, data: { passkeys } });
    } catch (err) {
      next(err);
    }
  };

  registerOptions = async (req, res, next) => {
    try {
      const options = await this.passkeyService.generateRegistrationOptions(req.auth.userId);
      res.json({ success: true, data: { options } });
    } catch (err) {
      next(err);
    }
  };

  registerVerify = async (req, res, next) => {
    try {
      const { response, friendlyName } = req.body || {};
      const result = await this.passkeyService.verifyRegistration(req.auth.userId, { response, friendlyName });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  loginOptions = async (req, res, next) => {
    try {
      const { identifier } = req.body || {};
      const result = await this.passkeyService.generateAuthenticationOptions({ identifier });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  loginVerify = async (req, res, next) => {
    try {
      const { challengeToken, response, rememberMe } = req.body || {};
      const result = await this.passkeyService.verifyAuthentication({ challengeToken, response, rememberMe }, req);
      if (result.mfaRequired) {
        const pendingToken = await this.mfaService.issueMfaPendingToken({
          userId: result.userId,
          rememberMe: result.rememberMe,
          method: 'passkey',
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

  remove = async (req, res, next) => {
    try {
      const result = await this.passkeyService.deletePasskey(req.auth.userId, req.params.passkeyId);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };
}
