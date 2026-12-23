import express from 'express';
import multer from 'multer';
import { requireFeature } from '../middleware/featureGuard.js';
import { requireOtpPurposeFeature } from '../middleware/otpPurposeGuard.js';
import { isLocalDevelopmentEmailInspectionAllowed } from '../utils/devEmailAccess.js';

/**
 * Customer-facing authentication Express router.
 * Excludes all administrative endpoints so customer apps never expose admin APIs.
 */
export function buildCustomerRouter({
  config,
  controllers,
  middleware,
  rateLimiters,
}) {
  const router = express.Router();
  const { authRequired, csrfRequired, tenantContext, tenantParamContext } = middleware;
  const {
    configCtrl,
    authCtrl,
    verificationCtrl,
    passwordCtrl,
    oauthCtrl,
    mfaCtrl,
    passkeyCtrl,
    accountCtrl,
    sessionCtrl,
    adminCtrl,
    tenantCtrl,
    devEmailCtrl,
  } = controllers;

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: config.storage.maxAvatarBytes || 2 * 1024 * 1024 },
  });

  const feat = (id) => requireFeature(config, id);
  const otpPurpose = requireOtpPurposeFeature(config);

  // Public configuration & CSRF initialization
  router.get('/config', configCtrl.getPublicConfig);
  router.get('/csrf', authCtrl.initCsrf);

  // Development email inspection requires explicit local authorization.
  if (isLocalDevelopmentEmailInspectionAllowed(config) && devEmailCtrl) {
    router.get('/dev/email-outbox', rateLimiters.general, devEmailCtrl.listOutbox);
    router.get('/dev/email-otp', rateLimiters.general, devEmailCtrl.latestOtp);
  }

  // Core authentication
  router.post('/register', rateLimiters.general, csrfRequired, feat('signup'), authCtrl.register);
  router.post('/login', rateLimiters.login, csrfRequired, feat('login'), authCtrl.login);
  router.post('/refresh', rateLimiters.general, csrfRequired, feat('login'), authCtrl.refresh);
  router.post('/logout', csrfRequired, authRequired, authCtrl.logout);
  router.get('/me', authRequired, authCtrl.me);

  // Passwordless OTP & Magic Link login
  router.post('/login/otp/request', rateLimiters.otp, csrfRequired, feat('passwordless-login'), authCtrl.requestPasswordlessOtp);
  router.post('/login/otp/verify', rateLimiters.login, csrfRequired, feat('passwordless-login'), authCtrl.verifyPasswordlessOtp);
  router.post('/login/magic-link/request', rateLimiters.otp, csrfRequired, feat('magic-link-login'), authCtrl.requestMagicLink);
  router.post('/login/magic-link/verify', rateLimiters.login, csrfRequired, feat('magic-link-login'), authCtrl.verifyMagicLink);

  // OTP & Verification
  // Shared generic OTP endpoints: owned by `email-otp`, plus purpose-aware gating inside
  // VerificationController (email_verification needs email-verification, password_reset needs
  // forgot-password/reset-password, passwordless_login needs passwordless-login, ...).
  router.post('/otp/send', rateLimiters.otp, csrfRequired, feat('email-otp'), otpPurpose, verificationCtrl.sendGenericOtp);
  router.post('/otp/verify', rateLimiters.login, csrfRequired, feat('email-otp'), otpPurpose, verificationCtrl.verifyGenericOtp);
  router.post('/otp/resend', rateLimiters.otp, csrfRequired, feat('email-otp'), otpPurpose, verificationCtrl.sendGenericOtp);
  router.post('/verify-email', rateLimiters.login, csrfRequired, feat('email-verification'), verificationCtrl.verifyEmail);
  router.post('/verify-email/resend', rateLimiters.otp, csrfRequired, feat('email-verification'), verificationCtrl.resendEmailVerification);

  // Password management
  router.post('/forgot-password', rateLimiters.otp, csrfRequired, feat('forgot-password'), passwordCtrl.forgotPassword);
  router.post('/forgot-password/resend', rateLimiters.otp, csrfRequired, feat('forgot-password'), passwordCtrl.forgotPassword);
  router.post('/forgot-password/verify', rateLimiters.login, csrfRequired, feat('reset-password'), passwordCtrl.verifyPasswordResetOtp);
  router.post('/reset-password', rateLimiters.login, csrfRequired, feat('reset-password'), passwordCtrl.resetPassword);
  router.post('/change-password', csrfRequired, authRequired, feat('change-password'), passwordCtrl.changePassword);

  // Social OAuth / OIDC (Authorization Code + PKCE)
  router.get('/oauth/:provider/url', rateLimiters.general, oauthCtrl.getLoginUrl);
  router.get('/oauth/:provider/link-url', authRequired, oauthCtrl.getLinkUrl);
  router.get(['/oauth/:provider/callback', '/oauth/:provider/callback/'], oauthCtrl.callback);
  router.get('/oauth/linked', authRequired, oauthCtrl.listLinked);
  router.delete('/oauth/:provider', csrfRequired, authRequired, oauthCtrl.unlink);

  // Multi-Factor Authentication (TOTP + Recovery Codes)
  router.get('/mfa/status', authRequired, feat('two-factor-authentication'), mfaCtrl.status);
  router.post('/mfa/totp/setup', csrfRequired, authRequired, feat('two-factor-authentication'), mfaCtrl.setupTotp);
  router.post('/mfa/totp/verify-setup', csrfRequired, authRequired, feat('two-factor-authentication'), mfaCtrl.verifySetupTotp);
  router.post('/mfa/challenge', rateLimiters.login, csrfRequired, feat('two-factor-authentication'), mfaCtrl.verifyChallenge);
  router.post('/mfa/recovery-codes/regenerate', csrfRequired, authRequired, feat('recovery-codes'), mfaCtrl.regenerateRecoveryCodes);
  router.post('/mfa/disable', csrfRequired, authRequired, feat('two-factor-authentication'), mfaCtrl.disableMfa);

  // Passkeys (WebAuthn)
  router.get('/passkeys', authRequired, feat('passkeys'), passkeyCtrl.list);
  router.post('/passkeys/register/options', csrfRequired, authRequired, feat('passkeys'), passkeyCtrl.registerOptions);
  router.post('/passkeys/register/verify', csrfRequired, authRequired, feat('passkeys'), passkeyCtrl.registerVerify);
  router.post('/passkeys/login/options', rateLimiters.general, csrfRequired, feat('passkeys'), passkeyCtrl.loginOptions);
  router.post('/passkeys/login/verify', rateLimiters.login, csrfRequired, feat('passkeys'), passkeyCtrl.loginVerify);
  router.delete('/passkeys/:passkeyId', csrfRequired, authRequired, feat('passkeys'), passkeyCtrl.remove);

  // Profile & Account Settings
  router.patch('/profile', csrfRequired, authRequired, feat('profile-management'), accountCtrl.updateProfile);
  router.post('/profile/avatar', csrfRequired, authRequired, feat('profile-avatar'), upload.single('avatar'), accountCtrl.uploadAvatar);
  router.delete('/profile/avatar', csrfRequired, authRequired, feat('profile-avatar'), accountCtrl.removeAvatar);
  router.get('/profile/avatar/file/:storageKey', feat('profile-avatar'), accountCtrl.serveAvatarFile);

  router.post('/account/change-email', csrfRequired, authRequired, feat('change-email'), accountCtrl.requestEmailChange);
  router.post('/account/change-email/confirm', csrfRequired, authRequired, feat('change-email'), accountCtrl.confirmEmailChange);
  router.post('/account/deactivate', csrfRequired, authRequired, feat('account-deactivation'), accountCtrl.deactivate);
  router.post('/account/delete', csrfRequired, authRequired, feat('account-deletion'), accountCtrl.deleteAccount);
  router.get('/account/export', authRequired, feat('account-deletion'), accountCtrl.exportData);

  // Sessions & Devices
  router.get('/sessions', authRequired, feat('session-management'), sessionCtrl.list);
  router.post('/sessions/revoke-others', csrfRequired, authRequired, feat('session-management'), sessionCtrl.revokeOthers);
  router.post('/sessions/revoke-all', csrfRequired, authRequired, feat('logout-all-devices'), sessionCtrl.revokeAll);
  router.delete('/sessions/:sessionId', csrfRequired, authRequired, feat('session-management'), sessionCtrl.revoke);

  // Public Invitation Validation (used by registration UI)
  router.get('/invitations/validate', feat('invitation-registration'), adminCtrl.validateInvitation);

  // Optional Multi-Tenancy
  router.get('/tenants', authRequired, feat('multi-tenancy'), tenantContext, tenantCtrl.list);
  router.post('/tenants', csrfRequired, authRequired, feat('multi-tenancy'), tenantCtrl.create);
  router.post('/tenants/:tenantId/switch', csrfRequired, authRequired, feat('multi-tenancy'), tenantCtrl.switchTenant);
  router.get('/tenants/:tenantId/members', authRequired, feat('multi-tenancy'), tenantParamContext, tenantCtrl.listMembers);

  return router;
}
