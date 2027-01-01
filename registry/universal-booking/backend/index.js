import crypto from 'node:crypto';
import { resolveFeatures, resolveFeaturesForPreset, BOOKING_FEATURES } from './config/features.js';
import { DEFAULT_SETTINGS } from './config/defaultSettings.js';
import { createFeatureGuard } from './middleware/featureGuard.js';
import { createAuthAdapter, createAuthMiddleware } from './middleware/authMiddleware.js';
import { createRateLimiter } from './middleware/rateLimit.js';
import { createCsrfGuard } from './middleware/csrf.js';
import { bookingErrorHandler } from './middleware/errorHandler.js';
import { createNoopPaymentProvider } from './providers/paymentInterface.js';
import { createNoopNotificationProvider } from './providers/notificationInterface.js';
import { normalizeInventoryAdapter } from './providers/inventoryInterface.js';
import { createMysqlRepositories } from './repositories/index.js';
import { createAvailabilityService } from './services/availabilityService.js';
import { createPricingService } from './services/pricingService.js';
import { createBookingService } from './services/bookingService.js';
import { createCartService } from './services/cartService.js';
import { createOperationsService } from './services/operationsService.js';
import { createPublicController } from './controllers/publicController.js';
import { createBookingController } from './controllers/bookingController.js';
import { createFeatureControllers } from './controllers/featureControllers.js';
import { createBookingRouter } from './routes/createBookingRouter.js';
import { optionalModules } from './optionalLoaders.js';

/**
 * Reusable Universal Booking Module factory.
 * Mounts onto any host Express application without owning the Express app or auth system.
 */
export function createBookingModule(options = {}) {
  const tablePrefix = options.tablePrefix || process.env.BOOKING_TABLE_PREFIX || 'booking_';
  const features = options.presetKey
    ? resolveFeaturesForPreset(options.presetKey, options.features || {})
    : resolveFeatures(options.features || {});
  const settings = {
    ...DEFAULT_SETTINGS,
    ...(options.config || {}),
    timezone: options.config?.timezone || process.env.BOOKING_DEFAULT_TIMEZONE || DEFAULT_SETTINGS.timezone,
    currency: options.config?.currency || process.env.BOOKING_DEFAULT_CURRENCY || DEFAULT_SETTINGS.currency,
  };
  if (!options.config?.industryPreset && options.presetKey) {
    settings.industryPreset = options.presetKey;
  }

  const repos =
    options.repositories ||
    (options.pool ? createMysqlRepositories({ pool: options.pool, tablePrefix }) : null);

  if (!repos) {
    throw new Error('createBookingModule requires a mysql2/promise "pool" or custom "repositories".');
  }

  // Pass repos into createAuthAdapter so DB role_permissions are enforced at runtime
  const authAdapter = createAuthAdapter(options.authAdapter || {}, { repos });
  const authMiddleware = createAuthMiddleware(authAdapter);

  // Tenant-aware dynamic feature resolver: honors startup options.features until
  // presetFeatures or featureOverrides are saved in DB settings (e.g., via applyPreset).
  const featureCache = new Map(); // tenantId -> { value, expiresAt }
  const invalidateFeatureCache = (tenantId = null) => {
    if (tenantId) featureCache.delete(String(tenantId));
    else featureCache.clear();
  };
  const resolveTenantFeatures = async (tenantId = 'default') => {
    const key = String(tenantId || 'default');
    const cached = featureCache.get(key);
    if (cached && Date.now() < cached.expiresAt) return cached.value;
    let effective = features;
    try {
      const dbSettings = await repos.core.getSettings(key);
      const presetFeatures = dbSettings?.presetFeatures?.value;
      const overrides = dbSettings?.featureOverrides?.value;
      if (
        (presetFeatures && typeof presetFeatures === 'object') ||
        (overrides && typeof overrides === 'object' && Object.keys(overrides).length > 0)
      ) {
        effective = resolveFeatures({
          ...features,
          ...(presetFeatures && typeof presetFeatures === 'object' ? presetFeatures : {}),
          ...(overrides && typeof overrides === 'object' ? overrides : {}),
        });
      }
    } catch {
      effective = features;
    }
    featureCache.set(key, { value: effective, expiresAt: Date.now() + 5000 });
    return effective;
  };

  const requireFeature = createFeatureGuard(resolveTenantFeatures);
  const rateLimiter = createRateLimiter(options.rateLimit || {
    windowMs: Number(process.env.BOOKING_RATE_LIMIT_WINDOW_MS || 60000),
    max: Number(process.env.BOOKING_RATE_LIMIT_MAX || 120),
    store: options.rateLimitStore || null,
  });
  const csrfGuard = createCsrfGuard({
    allowedOrigins:
      options.allowedOrigins ||
      (process.env.BOOKING_ALLOWED_ORIGINS
        ? process.env.BOOKING_ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean)
        : []),
  });

  // Automatically select configured optional Stripe / SMTP providers if installed and requested via env
  const defaultPaymentProvider =
    process.env.PAYMENT_PROVIDER === 'stripe' && optionalModules.createStripePaymentAdapter
      ? optionalModules.createStripePaymentAdapter(options.stripe || {})
      : createNoopPaymentProvider();
  const defaultNotificationProvider =
    process.env.NOTIFICATION_EMAIL_PROVIDER === 'smtp' && optionalModules.createSmtpNotificationAdapter
      ? optionalModules.createSmtpNotificationAdapter(options.smtp || {})
      : createNoopNotificationProvider();

  const paymentProvider = options.paymentProvider || defaultPaymentProvider;
  const notificationProvider = options.notificationProvider || defaultNotificationProvider;
  const calendarProvider =
    options.calendarProvider ||
    (optionalModules.createGoogleCalendarAdapter
      ? optionalModules.createGoogleCalendarAdapter(options.googleCalendar || {})
      : null);
  const inventoryProvider = normalizeInventoryAdapter(options.inventoryProvider || null);
  const guestTokenSecret =
    options.guestTokenSecret ||
    process.env.BOOKING_GUEST_TOKEN_SECRET ||
    crypto.randomBytes(32).toString('hex');

  const realtimeEventBus =
    options.realtimeEventBus ||
    (optionalModules.createRealtimeEventBus ? optionalModules.createRealtimeEventBus() : null);
  const integrationEventService = optionalModules.createIntegrationEventService
    ? optionalModules.createIntegrationEventService({
        repos,
        subscribers: options.integrationSubscribers || [],
        resolveTenantFeatures,
      })
    : null;

  const availabilityService = createAvailabilityService({ repos, features, settings });
  const pricingService = createPricingService({ repos, features, settings });
  const cartService = createCartService({ repos, pricingService, availabilityService });
  const operationsService = createOperationsService({ repos, pricingService, settings });
  const notificationOutboxService = optionalModules.createNotificationOutboxService
    ? optionalModules.createNotificationOutboxService({
        repos,
        notificationProvider,
        settings,
        resolveTenantFeatures,
      })
    : null;
  const calendarSyncService =
    optionalModules.createCalendarSyncService && calendarProvider
      ? optionalModules.createCalendarSyncService({ repos, calendarProvider })
      : null;

  const bookingService = createBookingService({
    repos,
    availabilityService,
    pricingService,
    operationsService,
    features,
    settings,
    paymentProvider,
    notificationOutboxService,
    calendarSyncService,
    guestTokenSecret,
    realtimeEventBus,
    integrationEventService,
    resolveTenantFeatures,
  });

  const recurringService = optionalModules.createRecurringService
    ? optionalModules.createRecurringService({ repos, bookingService, availabilityService })
    : null;
  const packageService = optionalModules.createPackageService
    ? optionalModules.createPackageService({ repos })
    : null;
  const groupService = optionalModules.createGroupService
    ? optionalModules.createGroupService({ repos })
    : null;
  const waitlistService = optionalModules.createWaitlistService
    ? optionalModules.createWaitlistService({ repos, notificationOutboxService })
    : null;
  const reportService = optionalModules.createReportService
    ? optionalModules.createReportService({ repos })
    : null;
  const dashboardService = optionalModules.createDashboardService
    ? optionalModules.createDashboardService({ repos })
    : null;
  const worker = optionalModules.createReminderWorker
    ? optionalModules.createReminderWorker({
        repos,
        notificationOutboxService,
        integrationEventService,
        features,
        resolveTenantFeatures,
        batchSize: Number(process.env.BOOKING_WORKER_BATCH_SIZE || 25),
      })
    : {
        runOnce: async () => ({
          expiredHolds: await repos.booking.expireStaleHolds(new Date()),
          outbox: { processed: 0, sent: 0, failed: 0, skipped: true },
          integrationEvents: { processed: 0, delivered: 0, failed: 0, skipped: true },
          ranAt: new Date().toISOString(),
        }),
        start: () => () => {},
      };

  const publicController = createPublicController({
    repos,
    availabilityService,
    pricingService,
    cartService,
    features,
    resolveTenantFeatures,
    settings,
    paymentProvider,
    calendarProvider,
    inventoryProvider,
  });
  const bookingController = createBookingController({ repos, bookingService, operationsService, moduleSettings: settings });
  const featureControllers = createFeatureControllers({
    repos,
    recurringService,
    packageService,
    groupService,
    waitlistService,
    paymentProvider,
    calendarSyncService,
    calendarProvider,
    realtimeEventBus,
    integrationEventService,
  });
  const staffPortalController = optionalModules.createStaffPortalController
    ? optionalModules.createStaffPortalController({ repos, bookingService, operationsService, settings })
    : null;
  const adminController = optionalModules.createAdminController
    ? optionalModules.createAdminController({
        repos,
        bookingService,
        operationsService,
        groupService,
        waitlistService,
        reportService,
        dashboardService,
        settings,
        baseFeatures: features,
        resolveTenantFeatures,
        invalidateFeatureCache,
        paymentProvider,
        notificationProvider,
        inventoryProvider,
        integrationEventService,
      })
    : null;

  const router = createBookingRouter({
    requireFeature,
    authMiddleware,
    rateLimiter,
    csrfGuard,
    publicController,
    bookingController,
    featureControllers,
    staffPortalController,
    adminController,
    errorHandler: bookingErrorHandler,
  });

  return {
    router,
    features,
    settings,
    worker,
    realtimeEventBus,
    services: {
      availabilityService,
      pricingService,
      cartService,
      operationsService,
      bookingService,
      recurringService,
      packageService,
      groupService,
      waitlistService,
      notificationOutboxService,
      calendarSyncService,
      reportService,
      dashboardService,
      integrationEventService,
    },
    repositories: repos,
    middleware: {
      requireFeature,
      ...authMiddleware,
    },
    providers: {
      paymentProvider,
      notificationProvider,
      calendarProvider,
      inventoryProvider,
    },
  };
}

export const createStripePaymentAdapter = optionalModules.createStripePaymentAdapter;
export const createSmtpNotificationAdapter = optionalModules.createSmtpNotificationAdapter;
export const createGoogleCalendarAdapter = optionalModules.createGoogleCalendarAdapter;
export { BOOKING_FEATURES };
