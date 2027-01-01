import { setAuthCookies, buildCookieOptions } from '../utils/cookies.js';
import { AuthError, ERROR_CODES } from '../utils/errors.js';

const OAUTH_NONCE_COOKIE = 'ua_oauth_state_nonce';

function renderPopupCallbackHtml(payload) {
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const ok = payload.type === 'OAUTH_AUTH_SUCCESS' || payload.type === 'OAUTH_MFA_REQUIRED';
  return `<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>OAuth Callback</title></head>
  <body>
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = ${ok ? "'/'" : "'/login'"};
        }
      })();
    </script>
    <p>${ok ? 'Authentication successful. You may close this window.' : 'Authentication could not be completed.'}</p>
  </body>
</html>`;
}

export class OAuthController {
  constructor({ oauthService, mfaService, config }) {
    this.oauthService = oauthService;
    this.mfaService = mfaService;
    this.config = config;
  }

  _nonceCookieOptions(provider) {
    return buildCookieOptions(this.config, {
      path: `${this.config.apiPrefix}/oauth/${provider}/callback`,
      maxAge: 10 * 60 * 1000,
    });
  }

  getLoginUrl = (req, res, next) => {
    try {
      const { provider } = req.params;
      const { url, browserNonce } = this.oauthService.createAuthorizationUrl(provider);
      res.cookie(OAUTH_NONCE_COOKIE, browserNonce, this._nonceCookieOptions(provider));
      res.json({ success: true, data: { url } });
    } catch (err) {
      next(err);
    }
  };

  getLinkUrl = (req, res, next) => {
    try {
      const { provider } = req.params;
      const { url, browserNonce } = this.oauthService.createAuthorizationUrl(provider, {
        linkUserId: req.auth.userId,
      });
      res.cookie(OAUTH_NONCE_COOKIE, browserNonce, this._nonceCookieOptions(provider));
      res.json({ success: true, data: { url } });
    } catch (err) {
      next(err);
    }
  };

  callback = async (req, res) => {
    const { provider } = req.params;
    const { code, state, error } = req.query;
    const browserNonce = req.cookies?.[OAUTH_NONCE_COOKIE];
    res.clearCookie(OAUTH_NONCE_COOKIE, this._nonceCookieOptions(provider));

    if (error || !code || !state) {
      return res.status(400).type('html').send(
        renderPopupCallbackHtml({ type: 'OAUTH_AUTH_ERROR', error: String(error || 'OAuth authorization declined') }),
      );
    }

    try {
      const result = await this.oauthService.handleCallback(
        provider,
        { code: String(code), state: String(state), browserNonce },
        req,
      );

      if (result.linked) {
        return res.type('html').send(renderPopupCallbackHtml({ type: 'OAUTH_AUTH_SUCCESS', linked: true }));
      }

      if (result.mfaRequired) {
        const pendingToken = await this.mfaService.issueMfaPendingToken({
          userId: result.userId,
          rememberMe: result.rememberMe,
          method: `oauth:${provider}`,
        });
        res.cookie(
          this.config.cookies.mfaPendingCookieName,
          pendingToken,
          buildCookieOptions(this.config, { maxAge: 5 * 60 * 1000 }),
        );
        return res.type('html').send(renderPopupCallbackHtml({ type: 'OAUTH_MFA_REQUIRED' }));
      }

      setAuthCookies(res, this.config, result.session);
      return res.type('html').send(renderPopupCallbackHtml({ type: 'OAUTH_AUTH_SUCCESS' }));
    } catch (err) {
      const msg = err instanceof AuthError ? err.message : 'OAuth authentication failed';
      return res.status(400).type('html').send(renderPopupCallbackHtml({ type: 'OAUTH_AUTH_ERROR', error: msg }));
    }
  };

  listLinked = async (req, res, next) => {
    try {
      const accounts = await this.oauthService.listLinkedAccounts(req.auth.userId);
      res.json({ success: true, data: { accounts } });
    } catch (err) {
      next(err);
    }
  };

  unlink = async (req, res, next) => {
    try {
      const result = await this.oauthService.unlinkProvider(req.auth.userId, req.params.provider);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };
}
