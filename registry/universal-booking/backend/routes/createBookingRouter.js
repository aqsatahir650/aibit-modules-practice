import express from 'express';
import { BOOKING_FEATURES } from '../config/features.js';

export function createBookingRouter({
  requireFeature,
  authMiddleware,
  rateLimiter,
  csrfGuard,
  publicController,
  bookingController,
  featureControllers,
  staffPortalController,
  adminController,
  errorHandler,
}) {
  const router = express.Router();

  router.use(rateLimiter);
  if (csrfGuard) router.use(csrfGuard);
  router.use(authMiddleware.attachBookingContext);

  // Public Configuration & Catalog
  router.get('/config', publicController.getPublicConfig);
  router.get('/presets', requireFeature(BOOKING_FEATURES.INDUSTRY_PRESETS), publicController.listPresets);
  router.get('/branches', requireFeature(BOOKING_FEATURES.MULTI_BRANCH), publicController.listBranches);
  router.get('/catalog', requireFeature(BOOKING_FEATURES.SERVICE_MANAGEMENT), publicController.listCatalog);
  router.get('/staff', requireFeature(BOOKING_FEATURES.STAFF_SCHEDULING), publicController.listStaff);
  router.get('/resources', requireFeature(BOOKING_FEATURES.RESOURCE_MANAGEMENT), publicController.listResources);

  // Availability & Pricing
  router.get('/availability/slots', requireFeature(BOOKING_FEATURES.APPOINTMENT_BOOKING), publicController.getAvailabilitySlots);
  router.get('/availability/calendar', requireFeature(BOOKING_FEATURES.APPOINTMENT_BOOKING), publicController.getAvailabilityCalendar);
  router.post('/availability/together', requireFeature(BOOKING_FEATURES.APPOINTMENT_BOOKING), publicController.getTogetherSchedules);
  router.get('/availability/discover', requireFeature(BOOKING_FEATURES.APPOINTMENT_BOOKING), publicController.discoverAvailability);
  router.get('/availability/diagnose', requireFeature(BOOKING_FEATURES.APPOINTMENT_BOOKING), publicController.diagnoseAvailability);
  router.get('/availability/overnight/search', requireFeature(BOOKING_FEATURES.OVERNIGHT_RESERVATIONS), publicController.searchOvernightRooms);
  router.get('/availability/overnight', requireFeature(BOOKING_FEATURES.OVERNIGHT_RESERVATIONS), publicController.checkOvernight);
  router.post('/pricing/quote', requireFeature(BOOKING_FEATURES.APPOINTMENT_BOOKING), publicController.calculateQuote);

  // Persistent Booking Cart (guest & authenticated)
  router.get('/cart', requireFeature(BOOKING_FEATURES.APPOINTMENT_BOOKING), publicController.getCart);
  router.post('/cart/items', requireFeature(BOOKING_FEATURES.APPOINTMENT_BOOKING), publicController.addCartItem);
  router.patch('/cart/items/:itemId', requireFeature(BOOKING_FEATURES.APPOINTMENT_BOOKING), publicController.updateCartItem);
  router.delete('/cart/items/:itemId', requireFeature(BOOKING_FEATURES.APPOINTMENT_BOOKING), publicController.removeCartItem);
  router.post('/cart/merge', requireFeature(BOOKING_FEATURES.APPOINTMENT_BOOKING), publicController.mergeCart);
  router.post('/cart/revalidate', requireFeature(BOOKING_FEATURES.APPOINTMENT_BOOKING), publicController.revalidateCart);
  router.delete('/cart', requireFeature(BOOKING_FEATURES.APPOINTMENT_BOOKING), publicController.clearCart);

  // Holds & Core Booking Flow
  router.post('/holds', requireFeature(BOOKING_FEATURES.APPOINTMENT_BOOKING), bookingController.createHold);
  router.post('/holds/replace', requireFeature(BOOKING_FEATURES.APPOINTMENT_BOOKING), bookingController.replaceHold);
  router.delete('/holds/:holdToken', requireFeature(BOOKING_FEATURES.APPOINTMENT_BOOKING), bookingController.releaseHold);
  router.post('/bookings', requireFeature(BOOKING_FEATURES.APPOINTMENT_BOOKING), bookingController.createBooking);
  router.post('/bookings/guest-verify', requireFeature(BOOKING_FEATURES.GUEST_BOOKING), bookingController.verifyGuest);
  router.get(
    '/bookings/my',
    requireFeature(BOOKING_FEATURES.CUSTOMER_BOOKING_HISTORY),
    authMiddleware.requireAuth,
    bookingController.listMyBookings
  );
  router.get(
    '/notifications/my',
    requireFeature(BOOKING_FEATURES.IN_APP_NOTIFICATIONS),
    authMiddleware.requireAuth,
    bookingController.listMyNotifications
  );
  router.post(
    '/notifications/:id/read',
    requireFeature(BOOKING_FEATURES.IN_APP_NOTIFICATIONS),
    authMiddleware.requireAuth,
    bookingController.markMyNotificationRead
  );
  router.get('/bookings/:id/ics', requireFeature(BOOKING_FEATURES.CALENDAR_EXPORT), bookingController.downloadBookingIcs);
  router.get('/bookings/:id/cancel-preview', requireFeature(BOOKING_FEATURES.BOOKING_CANCELLATION), bookingController.getCancellationPreview);
  router.get('/bookings/:id/invoice', requireFeature(BOOKING_FEATURES.APPOINTMENT_BOOKING), bookingController.getBookingInvoice);
  router.get('/bookings/:id', requireFeature(BOOKING_FEATURES.APPOINTMENT_BOOKING), bookingController.getBookingById);
  router.post('/bookings/:id/reschedule', requireFeature(BOOKING_FEATURES.BOOKING_RESCHEDULING), bookingController.rescheduleBooking);
  router.post('/bookings/:id/cancel', requireFeature(BOOKING_FEATURES.BOOKING_CANCELLATION), bookingController.cancelBooking);

  // Recurring Bookings
  router.post('/recurring', requireFeature(BOOKING_FEATURES.RECURRING_BOOKINGS), featureControllers.recurring.createSeries);
  router.get(
    '/recurring/my',
    requireFeature(BOOKING_FEATURES.RECURRING_BOOKINGS),
    authMiddleware.requireAuth,
    featureControllers.recurring.listMySeries
  );
  router.post(
    '/recurring/:ruleId/cancel',
    requireFeature(BOOKING_FEATURES.RECURRING_BOOKINGS),
    authMiddleware.requireAuth,
    featureControllers.recurring.cancelSeries
  );

  // Packages & Credits
  router.get('/packages', requireFeature(BOOKING_FEATURES.PACKAGE_BOOKING), featureControllers.packages.listAvailable);
  router.get(
    '/packages/my',
    requireFeature(BOOKING_FEATURES.PACKAGE_BOOKING),
    authMiddleware.requireAuth,
    featureControllers.packages.listMyPackages
  );
  router.post(
    '/packages/purchase',
    requireFeature(BOOKING_FEATURES.PACKAGE_BOOKING),
    authMiddleware.requireAuth,
    featureControllers.packages.purchase
  );

  // Memberships (Public catalog & customer enrollments)
  router.get('/memberships', requireFeature(BOOKING_FEATURES.APPOINTMENT_BOOKING), publicController.listPublicMemberships);
  router.get(
    '/memberships/my',
    requireFeature(BOOKING_FEATURES.APPOINTMENT_BOOKING),
    authMiddleware.requireAuth,
    publicController.listMyMemberships
  );

  // Group Classes / Sessions
  router.get('/groups/sessions', requireFeature(BOOKING_FEATURES.GROUP_BOOKINGS), featureControllers.groups.listSessions);

  // Waiting List
  router.post('/waitlist', requireFeature(BOOKING_FEATURES.WAITING_LIST), featureControllers.waitlist.join);
  router.get(
    '/waitlist/my',
    requireFeature(BOOKING_FEATURES.WAITING_LIST),
    authMiddleware.requireAuth,
    featureControllers.waitlist.listMine
  );
  router.post('/waitlist/:id/claim', requireFeature(BOOKING_FEATURES.WAITING_LIST), featureControllers.waitlist.claim);

  // Payment Webhook Callback
  router.post('/payments/callback', requireFeature(BOOKING_FEATURES.PAYMENT_INTEGRATION), featureControllers.payments.handleCallback);

  // Calendar Integration
  router.get(
    '/calendar/status',
    requireFeature(BOOKING_FEATURES.GOOGLE_CALENDAR),
    authMiddleware.requirePermission('booking:admin', ['admin', 'staff']),
    featureControllers.calendar.getStatus
  );
  router.post(
    '/calendar/connections',
    requireFeature(BOOKING_FEATURES.GOOGLE_CALENDAR),
    authMiddleware.requirePermission('booking:admin', ['admin']),
    featureControllers.calendar.connect
  );
  router.delete(
    '/calendar/connections/:id',
    requireFeature(BOOKING_FEATURES.GOOGLE_CALENDAR),
    authMiddleware.requirePermission('booking:admin', ['admin']),
    featureControllers.calendar.disconnect
  );
  router.post(
    '/calendar/sync/:bookingId',
    requireFeature(BOOKING_FEATURES.GOOGLE_CALENDAR),
    authMiddleware.requirePermission('booking:admin', ['admin', 'staff']),
    featureControllers.calendar.syncBooking
  );

  // Realtime Authorized Event Stream (SSE)
  router.get(
    '/events/stream',
    requireFeature(BOOKING_FEATURES.REALTIME_UPDATES),
    authMiddleware.requireAuth,
    featureControllers.realtime.stream
  );

  // Customer Favorites
  router.get(
    '/favorites/my',
    requireFeature(BOOKING_FEATURES.CUSTOMER_FAVORITES),
    authMiddleware.requireAuth,
    featureControllers.favorites.listMine
  );
  router.post(
    '/favorites',
    requireFeature(BOOKING_FEATURES.CUSTOMER_FAVORITES),
    authMiddleware.requireAuth,
    featureControllers.favorites.add
  );
  router.delete(
    '/favorites/:targetType/:targetId',
    requireFeature(BOOKING_FEATURES.CUSTOMER_FAVORITES),
    authMiddleware.requireAuth,
    featureControllers.favorites.remove
  );

  // Verified Booking Reviews
  router.get('/reviews', requireFeature(BOOKING_FEATURES.BOOKING_REVIEWS), featureControllers.reviews.listPublic);
  router.get(
    '/reviews/my',
    requireFeature(BOOKING_FEATURES.BOOKING_REVIEWS),
    authMiddleware.requireAuth,
    featureControllers.reviews.listMine
  );
  router.post(
    '/reviews',
    requireFeature(BOOKING_FEATURES.BOOKING_REVIEWS),
    authMiddleware.requireAuth,
    featureControllers.reviews.submit
  );

  // Staff Portal (only mounted when staffPortalController is installed)
  if (staffPortalController) {
    const staffRoles = ['staff', 'admin', 'super_admin', 'branch_admin', 'branch_manager'];
    router.get(
      '/staff-portal/schedule',
      requireFeature(BOOKING_FEATURES.STAFF_PORTAL),
      authMiddleware.requirePermission('booking:staff', staffRoles),
      staffPortalController.getSchedule
    );
    router.get(
      '/staff-portal/summary',
      requireFeature(BOOKING_FEATURES.STAFF_PORTAL),
      authMiddleware.requirePermission('booking:staff', staffRoles),
      staffPortalController.getSummary
    );
    router.post(
      '/staff-portal/bookings/:bookingId/status',
      requireFeature(BOOKING_FEATURES.STAFF_PORTAL),
      authMiddleware.requirePermission('booking:staff', staffRoles),
      staffPortalController.updateAppointmentStatus
    );
    router.post(
      '/staff-portal/bookings/:bookingId/items/:itemId/notes',
      requireFeature(BOOKING_FEATURES.STAFF_PORTAL),
      authMiddleware.requirePermission('booking:staff', staffRoles),
      staffPortalController.updateItemNotes
    );
    router.post(
      '/staff-portal/bookings/:bookingId/items/:itemId/status',
      requireFeature(BOOKING_FEATURES.STAFF_PORTAL),
      authMiddleware.requirePermission('booking:staff', staffRoles),
      staffPortalController.updateItemStatus
    );
    router.post(
      '/staff-portal/time-off',
      requireFeature(BOOKING_FEATURES.STAFF_PORTAL),
      authMiddleware.requirePermission('booking:staff', staffRoles),
      staffPortalController.requestTimeOff
    );
  }

  // Admin & Branch Management (only mounted when adminController is installed)
  if (adminController) {
  const adminOnly = [requireFeature(BOOKING_FEATURES.BOOKING_ADMIN), authMiddleware.requirePermission('booking:admin', ['admin', 'super_admin', 'branch_admin', 'branch_manager'])];
  const frontDesk = [requireFeature(BOOKING_FEATURES.BOOKING_ADMIN), authMiddleware.requirePermission('booking:front_desk', ['admin', 'super_admin', 'branch_admin', 'branch_manager', 'receptionist'])];
  const ownerOnly = [requireFeature(BOOKING_FEATURES.BOOKING_ADMIN), authMiddleware.requirePermission('booking:admin', ['admin', 'super_admin'])];

  router.get('/admin/bookings', ...frontDesk, adminController.listBookings);
  router.get('/admin/bookings/integrity', ...adminOnly, adminController.getBookingsIntegrityReport);
  router.post('/admin/bookings', ...frontDesk, adminController.createManualOrWalkInBooking);
  router.post('/admin/bookings/:id/status', ...frontDesk, adminController.transitionBookingStatus);
  router.post('/admin/bookings/:id/approve', ...adminOnly, requireFeature(BOOKING_FEATURES.APPROVAL_BOOKINGS), adminController.approveBooking);
  router.post('/admin/bookings/:id/reject', ...adminOnly, requireFeature(BOOKING_FEATURES.APPROVAL_BOOKINGS), adminController.rejectBooking);
  router.post('/admin/bookings/:id/reassign', ...adminOnly, adminController.reassignBooking);
  router.post('/admin/bookings/:id/refund', ...adminOnly, adminController.recordRefund);
  router.post('/admin/bookings/:id/items/:itemId/status', ...frontDesk, adminController.updateBookingItemStatus);
  router.post('/admin/bookings/:id/items/:itemId/refund', ...adminOnly, adminController.recordItemRefund);
  router.post('/admin/bookings/:id/change-preview', ...frontDesk, adminController.previewBookingChange);
  router.post('/admin/bookings/:id/change', ...frontDesk, adminController.commitBookingChange);
  router.get('/admin/bookings/:id/history', ...frontDesk, adminController.getBookingHistory);
  router.post('/admin/bookings/:id/payments', ...frontDesk, adminController.recordPayment);
  router.get('/admin/bookings/:id/cancel-preview', ...frontDesk, adminController.getCancellationPreview);
  router.get('/admin/customers', ...frontDesk, adminController.listCustomers);
  router.get('/admin/payments', ...adminOnly, adminController.listPaymentsAndRefunds);
  router.get('/admin/dues', ...frontDesk, adminController.listOutstandingDues);
  router.post('/admin/dues/:bookingId/waive', ...adminOnly, adminController.waiveDue);
  router.get('/admin/ledger', ...adminOnly, adminController.listLedger);
  router.get('/admin/waivers', ...adminOnly, adminController.listWaivers);
  router.get('/admin/memberships', ...adminOnly, adminController.listMemberships);
  router.post('/admin/memberships', ...adminOnly, adminController.saveMembership);
  router.get('/admin/memberships/customers', ...adminOnly, adminController.listCustomerMemberships);
  router.post('/admin/memberships/customers', ...adminOnly, adminController.assignCustomerMembership);
  router.get('/admin/rbac', ...ownerOnly, adminController.getRolePermissions);
  router.post('/admin/rbac', ...ownerOnly, adminController.saveRolePermissions);
  router.delete('/admin/rbac/:roleKey', ...ownerOnly, adminController.deleteRolePermissions);
  router.get('/admin/rbac/users', ...ownerOnly, adminController.listAdminAccessUsers);
  router.post('/admin/rbac/users', ...ownerOnly, adminController.saveAdminAccessUser);
  router.delete('/admin/rbac/users/:email', ...ownerOnly, adminController.deleteAdminAccessUser);
  router.get('/admin/calendar/export.ics', ...adminOnly, requireFeature(BOOKING_FEATURES.CALENDAR_EXPORT), adminController.exportCalendarIcs);
  router.post('/admin/presets/apply', ...ownerOnly, requireFeature(BOOKING_FEATURES.INDUSTRY_PRESETS), adminController.applyPreset);
  router.post('/admin/presets', ...ownerOnly, requireFeature(BOOKING_FEATURES.INDUSTRY_PRESETS), adminController.saveCustomPreset);
  router.delete('/admin/presets/:presetKey', ...ownerOnly, requireFeature(BOOKING_FEATURES.INDUSTRY_PRESETS), adminController.archiveCustomPreset);
  router.get('/admin/presets/:presetKey/export', ...ownerOnly, requireFeature(BOOKING_FEATURES.INDUSTRY_PRESETS), adminController.exportCustomPreset);
  router.get('/admin/readiness', ...adminOnly, adminController.getSetupReadiness);
  router.get('/admin/themes', ...adminOnly, adminController.getThemes);
  router.post('/admin/themes', ...adminOnly, adminController.saveTheme);
  router.post('/admin/themes/reset', ...adminOnly, adminController.resetTheme);
  router.post('/admin/themes/:id/rollback', ...adminOnly, adminController.rollbackTheme);
  router.get('/admin/inventory/status', ...adminOnly, requireFeature(BOOKING_FEATURES.INVENTORY_INTEGRATION), adminController.getInventoryStatus);
  router.get('/admin/services/:id/recipe', ...adminOnly, requireFeature(BOOKING_FEATURES.INVENTORY_INTEGRATION), adminController.getServiceRecipe);
  router.post('/admin/bookings/:id/items/:itemId/complete-with-materials', ...frontDesk, requireFeature(BOOKING_FEATURES.INVENTORY_INTEGRATION), adminController.completeItemWithMaterials);

  router.get('/admin/catalog', ...adminOnly, adminController.listCatalog);
  router.post('/admin/categories', ...adminOnly, adminController.saveCategory);
  router.delete('/admin/categories/:id', ...adminOnly, adminController.deleteCategory);
  router.post('/admin/services', ...adminOnly, adminController.saveService);
  router.put('/admin/services/:id', ...adminOnly, adminController.saveService);
  router.post('/admin/services/:id/duplicate', ...adminOnly, adminController.duplicateService);
  router.get('/admin/services/:id/impact', ...adminOnly, adminController.getServiceImpact);
  router.delete('/admin/services/:id', ...adminOnly, adminController.archiveService);

  router.get('/admin/branches', ...adminOnly, adminController.listBranches);
  router.post('/admin/branches', ...adminOnly, adminController.saveBranch);
  router.get('/admin/branches/:id/impact', ...adminOnly, adminController.getBranchImpact);
  router.post('/admin/branches/:id/status', ...ownerOnly, adminController.setBranchStatus);
  router.delete('/admin/branches/:id', ...ownerOnly, adminController.archiveBranch);
  router.post('/admin/holidays', ...adminOnly, adminController.saveHoliday);
  router.delete('/admin/holidays/:id', ...adminOnly, adminController.deleteHoliday);

  router.get('/admin/staff', ...adminOnly, adminController.listStaff);
  router.get('/admin/staff/integrity', ...adminOnly, adminController.getStaffIntegrityReport);
  router.post('/admin/staff', ...adminOnly, adminController.saveStaff);
  router.put('/admin/staff/:id', ...adminOnly, adminController.saveStaff);
  router.post('/admin/staff/:id/repair-shifts', ...adminOnly, adminController.repairStaffShifts);
  router.get('/admin/staff/:id/effective-services', ...adminOnly, adminController.getStaffEffectiveServices);
  router.get('/admin/staff/:id/impact', ...adminOnly, adminController.getStaffImpact);
  router.post('/admin/staff/:id/time-off', ...adminOnly, adminController.addStaffTimeOff);

  router.get('/admin/resources', ...adminOnly, adminController.listResources);
  router.post('/admin/resources', ...adminOnly, adminController.saveResource);
  router.post('/admin/resources/:id/housekeeping', ...frontDesk, adminController.updateResourceHousekeeping);
  router.post('/admin/blocks', ...adminOnly, adminController.createAvailabilityBlock);
  router.put('/admin/blocks/:id', ...adminOnly, adminController.updateAvailabilityBlock);
  router.delete('/admin/blocks/:id', ...adminOnly, adminController.deleteAvailabilityBlock);

  router.post('/admin/groups/sessions', ...adminOnly, requireFeature(BOOKING_FEATURES.GROUP_BOOKINGS), adminController.saveGroupSession);
  router.get('/admin/groups/sessions/:sessionId/participants', ...adminOnly, requireFeature(BOOKING_FEATURES.GROUP_BOOKINGS), adminController.listGroupParticipants);
  router.post('/admin/groups/sessions/:sessionId/participants/:participantId/attendance', ...adminOnly, requireFeature(BOOKING_FEATURES.GROUP_BOOKINGS), adminController.updateParticipantAttendance);

  router.get('/admin/packages', ...adminOnly, requireFeature(BOOKING_FEATURES.PACKAGE_BOOKING), adminController.listPackages);
  router.get('/admin/packages/:id', ...adminOnly, requireFeature(BOOKING_FEATURES.PACKAGE_BOOKING), adminController.getPackageById);
  router.get('/admin/packages/:id/impact', ...adminOnly, requireFeature(BOOKING_FEATURES.PACKAGE_BOOKING), adminController.getPackageImpact);
  router.post('/admin/packages', ...adminOnly, requireFeature(BOOKING_FEATURES.PACKAGE_BOOKING), adminController.savePackage);
  router.put('/admin/packages/:id', ...adminOnly, requireFeature(BOOKING_FEATURES.PACKAGE_BOOKING), adminController.savePackage);
  router.post('/admin/packages/:id/duplicate', ...adminOnly, requireFeature(BOOKING_FEATURES.PACKAGE_BOOKING), adminController.duplicatePackage);
  router.post('/admin/packages/:id/status', ...adminOnly, requireFeature(BOOKING_FEATURES.PACKAGE_BOOKING), adminController.updatePackageStatus);
  router.delete('/admin/packages/:id', ...adminOnly, requireFeature(BOOKING_FEATURES.PACKAGE_BOOKING), adminController.deletePackage);

  router.get('/admin/waitlist', ...adminOnly, requireFeature(BOOKING_FEATURES.WAITING_LIST), adminController.listWaitlist);
  router.post('/admin/waitlist/notify', ...adminOnly, requireFeature(BOOKING_FEATURES.WAITING_LIST), adminController.notifyWaitlist);

  router.get('/admin/coupons', ...adminOnly, requireFeature(BOOKING_FEATURES.BOOKING_DISCOUNTS), adminController.listCoupons);
  router.post('/admin/coupons', ...adminOnly, requireFeature(BOOKING_FEATURES.BOOKING_DISCOUNTS), adminController.saveCoupon);
  router.get('/admin/pricing-rules', ...adminOnly, requireFeature(BOOKING_FEATURES.BOOKING_DISCOUNTS), adminController.listPricingRules);
  router.post('/admin/pricing-rules', ...adminOnly, requireFeature(BOOKING_FEATURES.BOOKING_DISCOUNTS), adminController.savePricingRule);
  router.delete('/admin/pricing-rules/:id', ...adminOnly, requireFeature(BOOKING_FEATURES.BOOKING_DISCOUNTS), adminController.deletePricingRule);

  router.get('/admin/reviews', ...adminOnly, requireFeature(BOOKING_FEATURES.BOOKING_REVIEWS), adminController.listReviews);
  router.post('/admin/reviews/:id/moderate', ...adminOnly, requireFeature(BOOKING_FEATURES.BOOKING_REVIEWS), adminController.moderateReview);

  router.get('/admin/integration-events', ...ownerOnly, requireFeature(BOOKING_FEATURES.INTEGRATION_EVENTS), adminController.listIntegrationEvents);

  router.get('/admin/settings', ...adminOnly, adminController.getSettingsAndPolicies);
  router.post('/admin/settings', ...adminOnly, adminController.saveSetting);
  router.post('/admin/settings/reset', ...adminOnly, adminController.resetSetting);
  router.post('/admin/policies', ...adminOnly, adminController.savePolicy);
  router.delete('/admin/policies/:id', ...adminOnly, adminController.deletePolicy);
  router.post('/admin/custom-fields', ...adminOnly, adminController.saveCustomField);
  router.post('/admin/notification-templates', ...adminOnly, adminController.saveNotificationTemplate);

  router.get('/admin/dashboard/overview', ...adminOnly, requireFeature(BOOKING_FEATURES.BOOKING_REPORTS), adminController.getDashboardOverview);
  router.get('/admin/dashboard/drilldown', ...adminOnly, requireFeature(BOOKING_FEATURES.BOOKING_REPORTS), adminController.getDashboardDrilldown);
  router.get('/admin/reports', ...adminOnly, requireFeature(BOOKING_FEATURES.BOOKING_REPORTS), adminController.getReports);
  router.get('/admin/reports/export', ...adminOnly, requireFeature(BOOKING_FEATURES.BOOKING_REPORTS), adminController.exportReportsCsv);
  }

  router.use(errorHandler);
  return router;
}
