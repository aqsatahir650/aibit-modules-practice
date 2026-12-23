import { clearAuthCookies } from '../utils/cookies.js';

export class SessionController {
  constructor({ sessionService, config }) {
    this.sessionService = sessionService;
    this.config = config;
  }

  list = async (req, res, next) => {
    try {
      const sessions = await this.sessionService.listUserSessions(req.auth.userId, req.auth.sessionId);
      res.json({ success: true, data: { sessions } });
    } catch (err) {
      next(err);
    }
  };

  revoke = async (req, res, next) => {
    try {
      const result = await this.sessionService.revokeSession(req.auth.userId, req.params.sessionId);
      if (req.params.sessionId === req.auth.sessionId) {
        clearAuthCookies(res, this.config);
      }
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  revokeOthers = async (req, res, next) => {
    try {
      const result = await this.sessionService.revokeOtherSessions(req.auth.userId, req.auth.sessionId);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  revokeAll = async (req, res, next) => {
    try {
      const result = await this.sessionService.revokeAllSessions(req.auth.userId);
      clearAuthCookies(res, this.config);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };
}
