import { resolveFieldConfiguration } from '../config/fields.js';
import { FEATURE_DEFINITIONS } from '../config/features.js';
import { isLocalDevelopmentEmailInspectionAllowed } from '../utils/devEmailAccess.js';
import { publicCaptchaConfig } from '../utils/captcha.js';
import { resolveNavigationConfig } from '../utils/navigation.js';

export class ConfigController {
  constructor({ pool, emailProvider, oauthService, config }) {
    this.pool = pool;
    this.emailProvider = emailProvider;
    this.oauthService = oauthService;
    this.config = config;
  }

  getPublicConfig = async (_req, res) => {
    let databaseReady = Boolean(this.pool);
    if (this.pool) {
      try {
        await this.pool.query('SELECT 1');
      } catch {
        databaseReady = false;
      }
    }

    const fields = resolveFieldConfiguration(
      this.config.registration?.fieldOverrides,
      this.config.registration?.customFields,
      this.config.features,
    ).map(({ storageTarget: _st, ...publicField }) => publicField);

    res.json({
      success: true,
      data: {
        appName: this.config.appName,
        apiPrefix: this.config.apiPrefix,
        databaseReady,
        features: this.config.features,
        featureCatalog: Object.values(FEATURE_DEFINITIONS).map((f) => ({
          id: f.id,
          name: f.name,
          description: f.description,
          required: f.required,
          prerequisites: f.prerequisites,
          enabled: Boolean(this.config.features[f.id]),
        })),
        identifiers: this.config.identifiers,
        registration: {
          mode: this.config.registration.mode,
          fields,
        },
        passwordPolicy: {
          minLength: this.config.passwordPolicy.minLength,
          maxLength: this.config.passwordPolicy.maxLength,
          requireUppercase: this.config.passwordPolicy.requireUppercase,
          requireLowercase: this.config.passwordPolicy.requireLowercase,
          requireNumber: this.config.passwordPolicy.requireNumber,
          requireSpecial: this.config.passwordPolicy.requireSpecial,
        },
        otp: {
          length: this.config.otp.length,
          ttlSeconds: this.config.otp.ttlSeconds,
          resendCooldownSeconds: this.config.otp.resendCooldownSeconds,
          maxAttempts: this.config.otp.maxAttempts,
        },
        verification: this.config.verification,
        navigation: this.config.navigation || resolveNavigationConfig(this.config),
        legal: this.config.legal,
        branding: this.config.branding,
        admin: {
          enabled: this.config.admin?.enabled !== false,
        },
        captcha: publicCaptchaConfig(this.config),
        providers: {
          emailConfigured: Boolean(this.emailProvider?.isConfigured()),
          emailProvider: this.config.email?.provider || 'smtp',
          emailStatus: Boolean(this.emailProvider?.isConfigured())
            ? (this.config.email?.provider === 'test' ? 'development-test' : 'configured')
            : 'unconfigured',
          developmentEmailOutbox: isLocalDevelopmentEmailInspectionAllowed(this.config)
            ? `${this.config.apiPrefix}/dev/email-outbox`
            : null,
          developmentEmailOtp: isLocalDevelopmentEmailInspectionAllowed(this.config)
            ? `${this.config.apiPrefix}/dev/email-otp`
            : null,
          oauth: {
            google: this.oauthService.getProviderStatus('google'),
            github: this.oauthService.getProviderStatus('github'),
          },
        },
      },
    });
  };
}
