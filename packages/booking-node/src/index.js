import express from 'express';
import { createAuthorizationGuard, PERMISSIONS } from './core/authorization/authAdapter.js';
import { normalizeAndValidateConfig } from './core/config/configManager.js';
import { createMysqlPool, wrapDatabaseAdapter } from './core/database/mysqlAdapter.js';
import { errorHandler } from './core/errors/errorHandler.js';
import { BOOKING_EVENTS, createBookingEventBus } from './core/events/eventBus.js';
import { createFeatureRegistry, getFeatureManifest, validateFeatureConfiguration } from './feature-registry.js';
import { createAnalyticsRouter, createAnalyticsService } from './features/analytics/analyticsFeature.js';
import { createApprovalRouter, createApprovalService } from './features/approval/approvalFeature.js';
import { createAvailabilityRouter, createAvailabilityService } from './features/availability/availabilityFeature.js';
import { createBookingsRouter, createBookingsService } from './features/bookings/bookingsFeature.js';
import { createCancellationRouter, createCancellationService } from './features/cancellation/cancellationFeature.js';
import { createCustomFieldsRouter, createCustomFieldsService } from './features/custom-fields/customFieldsFeature.js';
import { createCustomersRouter, createCustomersService } from './features/customers/customersFeature.js';
import { createExportRouter, createExportService } from './features/export/exportFeature.js';
import { createHistoryRouter, createHistoryService } from './features/history/historyFeature.js';
import { createHolidaysRouter, createHolidaysService } from './features/holidays/holidaysFeature.js';
import { createReschedulingRouter, createReschedulingService } from './features/rescheduling/reschedulingFeature.js';
import { createResourcesRouter, createResourcesService } from './features/resources/resourcesFeature.js';
import { createServicesRouter, createServicesService } from './features/services/servicesFeature.js';
import { createSettingsRouter, createSettingsService } from './features/settings/settingsFeature.js';
import { createBookingJobs } from './jobs/bookingJobs.js';

export function createBookingModule({
  database,
  features,
  config = {},
  authorize,
  adapters = {},
  hooks = {},
  options = {},
} = {}) {

  const isProduction =
  process.env.NODE_ENV === 'production' ||
  options.nodeEnv === 'production';

if (
  isProduction &&
  !(options.ownershipSecret || process.env.BOOKING_OWNERSHIP_SECRET)
) {
  throw new Error(
      'BOOKING_OWNERSHIP_SECRET is required in production.'
  );
}

  const db = wrapDatabaseAdapter(database);
  const developerConfig = normalizeAndValidateConfig({
    ...config,
    ...(features ? { features: { ...(config?.features || {}), ...features } } : {}),
  });

  const featureRegistry = createFeatureRegistry(developerConfig.features);
  const authGuard = createAuthorizationGuard({
    authorize
});
  const eventBus = createBookingEventBus(hooks);

  const historyService = createHistoryService({ db, featureRegistry });
  const settingsService = createSettingsService({
    db,
    developerConfig,
    featureRegistry,
    auditLog: historyService,
  });

  const getConfig = (tenantId) => settingsService.getConfig(tenantId);

  const servicesService = createServicesService({ db, auditLog: historyService });
  const resourcesService = createResourcesService({ db, auditLog: historyService });
  const customersService = createCustomersService({ db, auditLog: historyService });
  const availabilityService = createAvailabilityService({
    db,
    getConfig,
    eventBus,
    auditLog: historyService,
  });
  const holidaysService = createHolidaysService({
    db,
    getConfig,
    eventBus,
    auditLog: historyService,
  });
  const customFieldsService = createCustomFieldsService({ db, auditLog: historyService });
  const bookingsService = createBookingsService({
    db,
    getConfig,
    customersService,
    eventBus,
    auditLog: historyService,
    authGuard,
    featureRegistry,
    options,
  });
  const cancellationService = createCancellationService({
    db,
    getConfig,
    bookingsService,
    eventBus,
    auditLog: historyService,
  });
  const reschedulingService = createReschedulingService({
    db,
    getConfig,
    bookingsService,
    eventBus,
    auditLog: historyService,
  });
  const approvalService = createApprovalService({ bookingsService });
  const exportService = createExportService({ bookingsService });
  const analyticsService = createAnalyticsService({ db });

  const jobs = createBookingJobs({ db, featureRegistry, eventBus, adapters });

  // Build modular Express router
  const router = express.Router();

  // Optional multi-tenant resolver from host application
  router.use((req, res, next) => {
    if (typeof options.resolveTenantId === 'function') {
      req.bookingTenantId = options.resolveTenantId(req) || 'default';
    } else {
      req.bookingTenantId = 'default';
    }
    next();
  });

  router.get('/health', async (req, res) => {
    try {
      const ok = await db.healthCheck();
      res.json({ success: true, status: ok ? 'healthy' : 'degraded', module: 'booking' });
    } catch (err) {
      res.status(503).json({ success: false, status: 'unhealthy', message: 'Database check failed.' });
    }
  });

  const exportRouter = createExportRouter({ exportService, featureRegistry, authGuard });
  const bookingsRouter = createBookingsRouter({ bookingsService, featureRegistry, authGuard, exportRouter });

  // Attach cancellation, rescheduling, approval onto /bookings
  bookingsRouter.use('/', createCancellationRouter({ cancellationService, bookingsService, featureRegistry }));
  bookingsRouter.use('/', createReschedulingRouter({ reschedulingService, bookingsService, featureRegistry }));
  bookingsRouter.use('/', createApprovalRouter({ approvalService, featureRegistry, authGuard }));

  router.use('/bookings', bookingsRouter);
  router.use('/services', createServicesRouter({ servicesService, featureRegistry, authGuard }));
  router.use('/resources', createResourcesRouter({ resourcesService, featureRegistry, authGuard }));
  router.use('/customers', createCustomersRouter({ customersService, featureRegistry, authGuard }));
  router.use('/availability', createAvailabilityRouter({ availabilityService, featureRegistry, authGuard }));
  router.use('/holidays', createHolidaysRouter({ holidaysService, featureRegistry, authGuard }));
  router.use('/custom-fields', createCustomFieldsRouter({ customFieldsService, featureRegistry, authGuard }));
  router.use('/dashboard', createAnalyticsRouter({ analyticsService, featureRegistry, authGuard }));
  router.use('/', createHistoryRouter({ historyService, bookingsService, featureRegistry, authGuard }));
  router.use('/', createSettingsRouter({ settingsService, featureRegistry, authGuard }));

  router.use(errorHandler({ nodeEnv: options.nodeEnv }));

  return {
    router,
    featureRegistry,
    services: {
      bookings: bookingsService,
      cancellation: cancellationService,
      rescheduling: reschedulingService,
      approval: approvalService,
      services: servicesService,
      resources: resourcesService,
      customers: customersService,
      availability: availabilityService,
      holidays: holidaysService,
      customFields: customFieldsService,
      analytics: analyticsService,
      settings: settingsService,
      history: historyService,
      export: exportService,
    },
    events: eventBus,
    jobs,
  };
}

export {
  BOOKING_EVENTS,
  PERMISSIONS,
  createMysqlPool,
  wrapDatabaseAdapter,
  createFeatureRegistry,
  getFeatureManifest,
  validateFeatureConfiguration,
};
