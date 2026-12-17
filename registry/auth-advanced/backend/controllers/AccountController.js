import { clearAuthCookies } from '../utils/cookies.js';
import { AuthError, ERROR_CODES } from '../utils/errors.js';

export class AccountController {
  constructor({ profileService, storageProvider, config }) {
    this.profileService = profileService;
    this.storageProvider = storageProvider;
    this.config = config;
  }

  updateProfile = async (req, res, next) => {
    try {
      const user = await this.profileService.updateProfile(req.auth.userId, req.body);
      res.json({ success: true, data: { user } });
    } catch (err) {
      next(err);
    }
  };

  uploadAvatar = async (req, res, next) => {
    try {
      if (!req.file?.buffer) {
        throw new AuthError(ERROR_CODES.VALIDATION_ERROR, 'Avatar image file is required.', 400);
      }
      const result = await this.profileService.uploadAvatar(req.auth.userId, req.file.buffer);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  removeAvatar = async (req, res, next) => {
    try {
      const result = await this.profileService.removeAvatar(req.auth.userId);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  serveAvatarFile = async (req, res, next) => {
    try {
      const { buffer, mime } = await this.storageProvider.readAvatar(req.params.storageKey);
      res.setHeader('Content-Type', mime);
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(buffer);
    } catch (err) {
      next(err);
    }
  };

  requestEmailChange = async (req, res, next) => {
    try {
      const { newEmail, currentPassword } = req.body || {};
      const result = await this.profileService.requestEmailChange(req.auth.userId, { newEmail, currentPassword }, req);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  confirmEmailChange = async (req, res, next) => {
    try {
      const { challengeId, code } = req.body || {};
      const result = await this.profileService.confirmEmailChange(req.auth.userId, { challengeId, code }, req);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  deactivate = async (req, res, next) => {
    try {
      const result = await this.profileService.deactivateAccount(req.auth.userId, req.body?.currentPassword);
      clearAuthCookies(res, this.config);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  deleteAccount = async (req, res, next) => {
    try {
      const result = await this.profileService.deleteAccount(req.auth.userId, req.body?.currentPassword);
      clearAuthCookies(res, this.config);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  };

  exportData = async (req, res, next) => {
    try {
      const data = await this.profileService.exportPersonalData(req.auth.userId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  };
}
