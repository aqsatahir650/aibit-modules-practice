import fs from 'node:fs';

/**
 * Loads optional backend modules only when their files exist on disk.
 * Uses top-level await once at module evaluation time so createBookingModule()
 * stays synchronous and backward-compatible even when physically excludable
 * optional feature files are omitted during selective installation.
 */
async function loadOptional(relativePath) {
  const url = new URL(relativePath, import.meta.url);
  if (!fs.existsSync(url)) return null;
  return import(url.href);
}

const [
  staffPortalControllerMod,
  adminControllerMod,
  recurringServiceMod,
  groupServiceMod,
  packageServiceMod,
  waitlistServiceMod,
  calendarSyncServiceMod,
  notificationOutboxServiceMod,
  reportServiceMod,
  dashboardServiceMod,
  realtimeEventBusMod,
  integrationEventServiceMod,
  reminderWorkerMod,
  stripePaymentAdapterMod,
  smtpNotificationAdapterMod,
  googleCalendarAdapterMod,
] = await Promise.all([
  loadOptional('./controllers/staffPortalController.js'),
  loadOptional('./controllers/adminController.js'),
  loadOptional('./services/recurringService.js'),
  loadOptional('./services/groupService.js'),
  loadOptional('./services/packageService.js'),
  loadOptional('./services/waitlistService.js'),
  loadOptional('./services/calendarSyncService.js'),
  loadOptional('./services/notificationOutboxService.js'),
  loadOptional('./services/reportService.js'),
  loadOptional('./services/dashboardService.js'),
  loadOptional('./services/realtimeEventBus.js'),
  loadOptional('./services/integrationEventService.js'),
  loadOptional('./jobs/reminderWorker.js'),
  loadOptional('./providers/stripePaymentAdapter.js'),
  loadOptional('./providers/smtpNotificationAdapter.js'),
  loadOptional('./providers/googleCalendarAdapter.js'),
]);

export const optionalModules = {
  createStaffPortalController: staffPortalControllerMod?.createStaffPortalController || null,
  createAdminController: adminControllerMod?.createAdminController || null,
  createRecurringService: recurringServiceMod?.createRecurringService || null,
  createGroupService: groupServiceMod?.createGroupService || null,
  createPackageService: packageServiceMod?.createPackageService || null,
  createWaitlistService: waitlistServiceMod?.createWaitlistService || null,
  createCalendarSyncService: calendarSyncServiceMod?.createCalendarSyncService || null,
  createNotificationOutboxService: notificationOutboxServiceMod?.createNotificationOutboxService || null,
  createReportService: reportServiceMod?.createReportService || null,
  createDashboardService: dashboardServiceMod?.createDashboardService || null,
  createRealtimeEventBus: realtimeEventBusMod?.createRealtimeEventBus || null,
  createIntegrationEventService: integrationEventServiceMod?.createIntegrationEventService || null,
  createReminderWorker: reminderWorkerMod?.createReminderWorker || null,
  createStripePaymentAdapter: stripePaymentAdapterMod?.createStripePaymentAdapter || null,
  createSmtpNotificationAdapter: smtpNotificationAdapterMod?.createSmtpNotificationAdapter || null,
  createGoogleCalendarAdapter: googleCalendarAdapterMod?.createGoogleCalendarAdapter || null,
};

export function getInstalledOptionalModules() {
  return Object.fromEntries(
    Object.entries(optionalModules).map(([key, fn]) => [key, typeof fn === 'function'])
  );
}
