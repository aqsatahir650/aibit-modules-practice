import { resolveAndValidateConfig } from './config/validateConfig.js';
import { MemoryRateLimitStore } from './utils/rateLimitStore.js';
import { createEmailProvider } from './providers/email/index.js';
import { createCaptchaProvider } from './providers/captcha/index.js';
import { createStorageProvider } from './providers/storage/index.js';

import { UserRepository } from './repositories/UserRepository.js';
import { SessionRepository } from './repositories/SessionRepository.js';
import { VerificationRepository } from './repositories/VerificationRepository.js';
import { SocialAccountRepository } from './repositories/SocialAccountRepository.js';
import { MfaRepository } from './repositories/MfaRepository.js';
import { PasskeyRepository } from './repositories/PasskeyRepository.js';
import { RbacRepository } from './repositories/RbacRepository.js';
import { AuditRepository } from './repositories/AuditRepository.js';
import { TenantRepository } from './repositories/TenantRepository.js';
import { SettingsRepository } from './repositories/SettingsRepository.js';

import { TokenService } from './services/TokenService.js';
import { OtpService } from './services/OtpService.js';
import { VerificationService } from './services/VerificationService.js';
import { PasswordService } from './services/PasswordService.js';
import { AuthService } from './services/AuthService.js';
import { MfaService } from './services/MfaService.js';
import { OAuthService } from './services/OAuthService.js';
import { PasskeyService } from './services/PasskeyService.js';
import { ProfileService } from './services/ProfileService.js';
import { SessionService } from './services/SessionService.js';
import { AdminService } from './services/AdminService.js';
import { TenantService } from './services/TenantService.js';

import { createCsrfMiddleware } from './middleware/csrfMiddleware.js';
import { createRateLimiter } from './middleware/rateLimitMiddleware.js';
import { createAuthMiddleware } from './middleware/authMiddleware.js';
import { createTenantMiddleware, createTenantParamMiddleware } from './middleware/tenantMiddleware.js';
import { createAdminAccessGuard } from './middleware/adminMiddleware.js';
import { requireRole, requirePermission } from './middleware/rbacMiddleware.js';
import { requireFeature, requireAnyFeature } from './middleware/featureGuard.js';
import { createErrorHandler } from './middleware/errorHandler.js';

import { ConfigController } from './controllers/ConfigController.js';
import { AuthController } from './controllers/AuthController.js';
import { VerificationController } from './controllers/VerificationController.js';
import { PasswordController } from './controllers/PasswordController.js';
import { OAuthController } from './controllers/OAuthController.js';
import { MfaController } from './controllers/MfaController.js';
import { PasskeyController } from './controllers/PasskeyController.js';
import { AccountController } from './controllers/AccountController.js';
import { SessionController } from './controllers/SessionController.js';
import { AdminController } from './controllers/AdminController.js';
import { TenantController } from './controllers/TenantController.js';
import { DevEmailController } from './controllers/DevEmailController.js';
import { buildAuthRouter, buildCustomerRouter, buildAdminRouter } from './routes/authRoutes.js';

function createRepositoryPlaceholder(pool) {
  return (
    pool || {
      isUnconfiguredPlaceholder: true,
      async query() {
        const { AuthError, ERROR_CODES } = await import('./utils/errors.js');
        throw new AuthError(
          ERROR_CODES.DATABASE_NOT_CONFIGURED,
          'MySQL database is not configured. Provide MYSQL_HOST, MYSQL_DATABASE, and MYSQL_USER.',
          503,
        );
      },
      async getConnection() {
        const { AuthError, ERROR_CODES } = await import('./utils/errors.js');
        throw new AuthError(
          ERROR_CODES.DATABASE_NOT_CONFIGURED,
          'MySQL database is not configured. Provide MYSQL_HOST, MYSQL_DATABASE, and MYSQL_USER.',
          503,
        );
      },
    }
  );
}

/**
 * Factory to instantiate the Universal Auth Express module.
 * Exposes unified router as well as separately mountable customerRouter and adminRouter.
 * @param {{
 *   pool?: any,
 *   config?: any,
 *   emailProvider?: any,
 *   captchaProvider?: any,
 *   storageProvider?: any,
 *   oauthProviders?: { google?: any, github?: any } | null,
 *   rateLimitStore?: any,
 * }} [options]
 * @returns {any}
 */
export function createAuthModule({
  pool = null,
  config: userConfig = {},
  emailProvider: customEmailProvider = null,
  captchaProvider: customCaptchaProvider = null,
  storageProvider: customStorageProvider = null,
  oauthProviders = null,
  rateLimitStore = new MemoryRateLimitStore(),
} = {}) {
  const config = resolveAndValidateConfig(userConfig);
  const p = config.tablePrefix || '';

  const emailProvider = customEmailProvider || createEmailProvider({ ...config.email, nodeEnv: config.nodeEnv });
  const captchaProvider = customCaptchaProvider || createCaptchaProvider({
    ...config.captcha,
    nodeEnv: config.nodeEnv,
  });
  const storageProvider = customStorageProvider || createStorageProvider(config.storage, config.apiPrefix);

  const repoPool = createRepositoryPlaceholder(pool);

  const repositories = {
    userRepo: new UserRepository(repoPool, p),
    sessionRepo: new SessionRepository(repoPool, p),
    verificationRepo: new VerificationRepository(repoPool, p),
    socialRepo: new SocialAccountRepository(repoPool, p),
    mfaRepo: new MfaRepository(repoPool, p),
    passkeyRepo: new PasskeyRepository(repoPool, p),
    rbacRepo: new RbacRepository(repoPool, p),
    auditRepo: new AuditRepository(pool ? repoPool : null, p),
    tenantRepo: new TenantRepository(repoPool, p),
    settingsRepo: new SettingsRepository(repoPool, p),
  };

  const tokenService = new TokenService({
    pool,
    sessionRepo: repositories.sessionRepo,
    userRepo: repositories.userRepo,
    auditRepo: repositories.auditRepo,
    emailProvider,
    config,
  });

  const otpService = new OtpService({
    pool,
    verificationRepo: repositories.verificationRepo,
    auditRepo: repositories.auditRepo,
    config,
  });

  const verificationService = new VerificationService({
    userRepo: repositories.userRepo,
    otpService,
    emailProvider,
    captchaProvider,
    auditRepo: repositories.auditRepo,
    config,
  });

  const passwordService = new PasswordService({
    pool,
    userRepo: repositories.userRepo,
    verificationRepo: repositories.verificationRepo,
    sessionRepo: repositories.sessionRepo,
    otpService,
    emailProvider,
    captchaProvider,
    auditRepo: repositories.auditRepo,
    config,
  });

  const authService = new AuthService({
    pool,
    userRepo: repositories.userRepo,
    rbacRepo: repositories.rbacRepo,
    auditRepo: repositories.auditRepo,
    sessionRepo: repositories.sessionRepo,
    tokenService,
    otpService,
    verificationService,
    emailProvider,
    captchaProvider,
    config,
  });

  const mfaService = new MfaService({
    pool,
    userRepo: repositories.userRepo,
    mfaRepo: repositories.mfaRepo,
    sessionRepo: repositories.sessionRepo,
    auditRepo: repositories.auditRepo,
    emailProvider,
    config,
  });

  const oauthService = new OAuthService({
    pool,
    userRepo: repositories.userRepo,
    socialRepo: repositories.socialRepo,
    passkeyRepo: repositories.passkeyRepo,
    rbacRepo: repositories.rbacRepo,
    auditRepo: repositories.auditRepo,
    authService,
    config,
    oauthProviders,
  });

  const passkeyService = new PasskeyService({
    pool,
    userRepo: repositories.userRepo,
    passkeyRepo: repositories.passkeyRepo,
    auditRepo: repositories.auditRepo,
    authService,
    config,
  });

  const profileService = new ProfileService({
    pool,
    userRepo: repositories.userRepo,
    sessionRepo: repositories.sessionRepo,
    auditRepo: repositories.auditRepo,
    otpService,
    emailProvider,
    storageProvider,
    authService,
    config,
  });

  const sessionService = new SessionService({
    sessionRepo: repositories.sessionRepo,
    auditRepo: repositories.auditRepo,
  });

  const adminService = new AdminService({
    pool,
    userRepo: repositories.userRepo,
    rbacRepo: repositories.rbacRepo,
    sessionRepo: repositories.sessionRepo,
    auditRepo: repositories.auditRepo,
    settingsRepo: repositories.settingsRepo,
    emailProvider,
    authService,
    config,
  });

  const tenantService = new TenantService({
    pool,
    tenantRepo: repositories.tenantRepo,
    sessionRepo: repositories.sessionRepo,
    auditRepo: repositories.auditRepo,
    config,
  });

  const services = {
    tokenService,
    otpService,
    verificationService,
    passwordService,
    authService,
    mfaService,
    oauthService,
    passkeyService,
    profileService,
    sessionService,
    adminService,
    tenantService,
  };

  const middleware = {
    authRequired: createAuthMiddleware({
      config,
      userRepo: repositories.userRepo,
      sessionRepo: repositories.sessionRepo,
      rbacRepo: repositories.rbacRepo,
    }),
    csrfRequired: createCsrfMiddleware(config),
    tenantContext: createTenantMiddleware({ config, tenantRepo: repositories.tenantRepo }),
    tenantParamContext: createTenantParamMiddleware({ config, tenantRepo: repositories.tenantRepo }),
    adminAccessGuard: createAdminAccessGuard({ config, tenantRepo: repositories.tenantRepo }),
    requireRole,
    requirePermission,
    requireFeature: (featureId) => requireFeature(config, featureId),
    requireAnyFeature: (...featureIds) => requireAnyFeature(config, ...featureIds),
  };

  const rateLimiters = {
    login: createRateLimiter({ store: rateLimitStore, windowMs: config.rateLimits.loginWindowMs, max: config.rateLimits.loginMax, keyPrefix: 'login' }),
    otp: createRateLimiter({ store: rateLimitStore, windowMs: config.rateLimits.otpWindowMs, max: config.rateLimits.otpMax, keyPrefix: 'otp' }),
    general: createRateLimiter({ store: rateLimitStore, windowMs: config.rateLimits.generalWindowMs, max: config.rateLimits.generalMax, keyPrefix: 'gen' }),
  };

  const controllers = {
    configCtrl: new ConfigController({ pool, emailProvider, oauthService, config }),
    authCtrl: new AuthController({ authService, tokenService, mfaService, sessionRepo: repositories.sessionRepo, config }),
    verificationCtrl: new VerificationController({ verificationService, otpService, config }),
    passwordCtrl: new PasswordController({ passwordService, config }),
    oauthCtrl: new OAuthController({ oauthService, mfaService, config }),
    mfaCtrl: new MfaController({ mfaService, authService, tokenService, userRepo: repositories.userRepo, auditRepo: repositories.auditRepo, config }),
    passkeyCtrl: new PasskeyController({ passkeyService, mfaService, config }),
    accountCtrl: new AccountController({ profileService, storageProvider, config }),
    sessionCtrl: new SessionController({ sessionService, config }),
    adminCtrl: new AdminController({
      adminService,
      rbacRepo: repositories.rbacRepo,
      sessionRepo: repositories.sessionRepo,
      auditRepo: repositories.auditRepo,
      config,
    }),
    tenantCtrl: new TenantController({ tenantService }),
    devEmailCtrl: new DevEmailController({ emailProvider, config }),
  };

  const errorHandler = createErrorHandler(config);

  const customerRouter = buildCustomerRouter({ config, controllers, middleware, rateLimiters });
  customerRouter.use(errorHandler);

  const adminRouter = buildAdminRouter({ config, controllers, middleware });
  adminRouter.use(errorHandler);

  const router = buildAuthRouter({ config, controllers, middleware, rateLimiters });
  router.use(errorHandler);

  return {
    router,
    customerRouter,
    adminRouter,
    config,
    services,
    repositories,
    middleware,
    errorHandler,
  };
}

/**
 * Factory for Arrangement #4 (Separate Admin Backend Service).
 * Shares identical domain logic, JWT validation, RBAC, tenant enforcement, and MySQL pool
 * while mounting only the protected administrative router + optional custom auth adapter.
 * @param {{
 *   pool?: any,
 *   config?: any,
 *   emailProvider?: any,
 *   authMiddlewareAdapter?: any,
 * }} [options]
 * @returns {any}
 */
export function createAdminAuthModule({
  pool = null,
  config: userConfig = {},
  emailProvider = null,
  authMiddlewareAdapter = null,
} = {}) {
  const base = createAuthModule({
    pool,
    config: userConfig,
    emailProvider,
  });

  if (!authMiddlewareAdapter) {
    return {
      router: base.adminRouter,
      adminRouter: base.adminRouter,
      config: base.config,
      services: {
        adminService: base.services.adminService,
        authService: base.services.authService,
      },
      repositories: base.repositories,
      middleware: base.middleware,
      errorHandler: base.errorHandler,
    };
  }

  // Re-wire custom token verification adapter when an external service validates admin tokens
  const customMiddleware = {
    ...base.middleware,
    authRequired: authMiddlewareAdapter,
  };
  const controllers = {
    configCtrl: new ConfigController({
      pool,
      emailProvider: base.services.authService.emailProvider,
      oauthService: base.services.oauthService,
      config: base.config,
    }),
    authCtrl: new AuthController({
      authService: base.services.authService,
      tokenService: base.services.tokenService,
      mfaService: base.services.mfaService,
      sessionRepo: base.repositories.sessionRepo,
      config: base.config,
    }),
    adminCtrl: new AdminController({
      adminService: base.services.adminService,
      rbacRepo: base.repositories.rbacRepo,
      sessionRepo: base.repositories.sessionRepo,
      auditRepo: base.repositories.auditRepo,
      config: base.config,
    }),
  };

  const router = buildAdminRouter({
    config: base.config,
    controllers,
    middleware: customMiddleware,
  });
  router.use(base.errorHandler);

  return {
    router,
    adminRouter: router,
    config: base.config,
    services: {
      adminService: base.services.adminService,
      authService: base.services.authService,
    },
    repositories: base.repositories,
    middleware: customMiddleware,
    errorHandler: base.errorHandler,
  };
}

export { FEATURE_DEFINITIONS, validateFeatureConfiguration } from './config/features.js';
export { resolveFieldConfiguration, DEFAULT_REGISTRATION_FIELDS } from './config/fields.js';
export {
  resolveAndValidateConfig,
  validateEnabledProviderRequirements,
  validateStartupEnvironment,
} from './config/validateConfig.js';
export { requireFeature, requireAnyFeature } from './middleware/featureGuard.js';
export {
  OTP_PURPOSE_FEATURE_RULES,
  assertOtpPurposeEnabled,
  requireOtpPurposeFeature,
} from './middleware/otpPurposeGuard.js';
export { buildCustomerRouter, buildAdminRouter, buildAuthRouter } from './routes/authRoutes.js';
export {
  createOAuthProviders,
  MockOAuthProvider,
  createMockOAuthProviders,
} from './providers/oauth/index.js';
