export function createAdminApiClient(bookingApi) {
  const qsOf = (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== null && v !== undefined && v !== '') qs.set(k, String(v));
    });
    const str = qs.toString();
    return str ? `?${str}` : '';
  };

  return {
    listBookings: (params = {}) => bookingApi.request(`/admin/bookings${qsOf(params)}`),
    createManualBooking: (payload, idempotencyKey = null) =>
      bookingApi.request('/admin/bookings', {
        method: 'POST',
        body: payload,
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
      }),
    transitionStatus: (id, status, reason = '', options = {}) =>
      bookingApi.request(`/admin/bookings/${id}/status`, {
        method: 'POST',
        body: { status, reason, ...(options?.override ? { override: true } : {}) },
      }),
    approveBooking: (id, reason = '') =>
      bookingApi.request(`/admin/bookings/${id}/approve`, { method: 'POST', body: { reason } }),
    rejectBooking: (id, reason = '') =>
      bookingApi.request(`/admin/bookings/${id}/reject`, { method: 'POST', body: { reason } }),
    reassignBooking: (id, payload) =>
      bookingApi.request(`/admin/bookings/${id}/reassign`, { method: 'POST', body: payload }),
    recordRefund: (id, payload) =>
      bookingApi.request(`/admin/bookings/${id}/refund`, { method: 'POST', body: payload }),
    recordPayment: (id, payload, idempotencyKey = null) =>
      bookingApi.request(`/admin/bookings/${id}/payments`, {
        method: 'POST',
        body: payload,
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
      }),
    getBookingInvoice: (id) => bookingApi.request(`/bookings/${id}/invoice`),
    getCancellationPreview: (id) =>
      bookingApi.request(`/admin/bookings/${id}/cancel-preview`),
    listCustomers: (params = {}) => bookingApi.request(`/admin/customers${qsOf(params)}`),
    listPayments: (params = {}) => bookingApi.request(`/admin/payments${qsOf(params)}`),
    exportCalendarIcs: (params = {}) => bookingApi.request(`/admin/calendar/export.ics${qsOf(params)}`),
    listPresets: () => bookingApi.request('/presets'),
    applyPreset: (presetKey, options = {}) =>
      bookingApi.request('/admin/presets/apply', {
        method: 'POST',
        body: { presetKey, ...(options || {}) },
      }),
    saveCustomPreset: (payload) => bookingApi.request('/admin/presets', { method: 'POST', body: payload }),
    rescheduleBooking: (id, payload) =>
      bookingApi.request(`/bookings/${id}/reschedule`, { method: 'POST', body: payload }),

    getCatalog: () => bookingApi.request('/admin/catalog'),
    saveCategory: (payload) => bookingApi.request('/admin/categories', { method: 'POST', body: payload }),
    deleteCategory: (id, reassignToCategoryId = null) =>
      bookingApi.request(`/admin/categories/${id}`, {
        method: 'DELETE',
        body: reassignToCategoryId ? { reassignToCategoryId } : undefined,
      }),
    saveService: (payload) =>
      payload?.id
        ? bookingApi.request(`/admin/services/${encodeURIComponent(payload.id)}`, { method: 'PUT', body: payload })
        : bookingApi.request('/admin/services', { method: 'POST', body: payload }),
    duplicateService: (id) => bookingApi.request(`/admin/services/${encodeURIComponent(id)}/duplicate`, { method: 'POST' }),
    archiveService: (id) => bookingApi.request(`/admin/services/${id}`, { method: 'DELETE' }),

    getBranches: () => bookingApi.request('/admin/branches'),
    saveBranch: (payload) => bookingApi.request('/admin/branches', { method: 'POST', body: payload }),
    getBranchImpact: (id) => bookingApi.request(`/admin/branches/${encodeURIComponent(id)}/impact`),
    setBranchStatus: (id, status) =>
      bookingApi.request(`/admin/branches/${encodeURIComponent(id)}/status`, { method: 'POST', body: { status } }),
    archiveBranch: (id) => bookingApi.request(`/admin/branches/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    saveHoliday: (payload) => bookingApi.request('/admin/holidays', { method: 'POST', body: payload }),
    deleteHoliday: (id) => bookingApi.request(`/admin/holidays/${id}`, { method: 'DELETE' }),

    getStaff: (params = {}) => bookingApi.request(`/admin/staff${qsOf(params)}`),
    getStaffIntegrity: (presetKey = '', branchId = null) =>
      bookingApi.request(`/admin/staff/integrity${qsOf({ ...(presetKey ? { presetKey } : {}), ...(branchId ? { branchId } : {}) })}`),
    saveStaff: (payload) =>
      payload?.id
        ? bookingApi.request(`/admin/staff/${encodeURIComponent(payload.id)}`, { method: 'PUT', body: payload })
        : bookingApi.request('/admin/staff', { method: 'POST', body: payload }),
    repairStaffShifts: (staffId, payload = {}) =>
      bookingApi.request(`/admin/staff/${encodeURIComponent(staffId)}/repair-shifts`, { method: 'POST', body: payload }),

    getResources: (params = {}) => bookingApi.request(`/admin/resources${qsOf(params)}`),
    saveResource: (payload) => bookingApi.request('/admin/resources', { method: 'POST', body: payload }),
    updateResourceHousekeeping: (id, payload) =>
      bookingApi.request(`/admin/resources/${encodeURIComponent(id)}/housekeeping`, { method: 'POST', body: payload }),
    createBlock: (payload) => bookingApi.request('/admin/blocks', { method: 'POST', body: payload }),
    updateBlock: (id, payload) =>
      bookingApi.request(`/admin/blocks/${encodeURIComponent(id)}`, { method: 'PUT', body: payload }),
    deleteBlock: (id) => bookingApi.request(`/admin/blocks/${id}`, { method: 'DELETE' }),

    saveGroupSession: (payload) => bookingApi.request('/admin/groups/sessions', { method: 'POST', body: payload }),
    listPackages: (params = {}) => bookingApi.request(`/admin/packages${qsOf(params)}`),
    getPackage: (id) => bookingApi.request(`/admin/packages/${encodeURIComponent(id)}`),
    getPackageImpact: (id) => bookingApi.request(`/admin/packages/${encodeURIComponent(id)}/impact`),
    savePackage: (payload) =>
      payload?.id
        ? bookingApi.request(`/admin/packages/${encodeURIComponent(payload.id)}`, { method: 'PUT', body: payload })
        : bookingApi.request('/admin/packages', { method: 'POST', body: payload }),
    duplicatePackage: (id) => bookingApi.request(`/admin/packages/${encodeURIComponent(id)}/duplicate`, { method: 'POST' }),
    updatePackageStatus: (id, status) =>
      bookingApi.request(`/admin/packages/${encodeURIComponent(id)}/status`, { method: 'POST', body: { status } }),
    deletePackage: (id) => bookingApi.request(`/admin/packages/${encodeURIComponent(id)}`, { method: 'DELETE' }),

    listWaitlist: (params = {}) => bookingApi.request(`/admin/waitlist${qsOf(params)}`),
    notifyWaitlist: (payload) => bookingApi.request('/admin/waitlist/notify', { method: 'POST', body: payload }),

    listCoupons: () => bookingApi.request('/admin/coupons'),
    saveCoupon: (payload) => bookingApi.request('/admin/coupons', { method: 'POST', body: payload }),

    getSettings: (params = {}) => bookingApi.request(`/admin/settings${qsOf(params)}`),
    saveSetting: (payload) => bookingApi.request('/admin/settings', { method: 'POST', body: payload }),
    resetSetting: (payload) => bookingApi.request('/admin/settings/reset', { method: 'POST', body: payload }),
    savePolicy: (payload) => bookingApi.request('/admin/policies', { method: 'POST', body: payload }),
    deletePolicy: (id) => bookingApi.request(`/admin/policies/${id}`, { method: 'DELETE' }),
    saveCustomField: (payload) => bookingApi.request('/admin/custom-fields', { method: 'POST', body: payload }),
    saveTemplate: (payload) => bookingApi.request('/admin/notification-templates', { method: 'POST', body: payload }),

    getCalendarStatus: () => bookingApi.request('/calendar/status'),
    connectCalendar: (payload) => bookingApi.request('/calendar/connections', { method: 'POST', body: payload }),
    disconnectCalendar: (id) => bookingApi.request(`/calendar/connections/${encodeURIComponent(String(id))}`, { method: 'DELETE' }),

    listPricingRules: (params = {}) => bookingApi.request(`/admin/pricing-rules${qsOf(params)}`),
    savePricingRule: (payload) => bookingApi.request('/admin/pricing-rules', { method: 'POST', body: payload }),
    deletePricingRule: (id) => bookingApi.request(`/admin/pricing-rules/${encodeURIComponent(String(id))}`, { method: 'DELETE' }),

    listReviews: (params = {}) => bookingApi.request(`/admin/reviews${qsOf(params)}`),
    moderateReview: (id, payload) =>
      bookingApi.request(`/admin/reviews/${encodeURIComponent(String(id))}/moderate`, { method: 'POST', body: payload }),

    listIntegrationEvents: (params = {}) => bookingApi.request(`/admin/integration-events${qsOf(params)}`),

    getDashboardOverview: (params = {}) => bookingApi.request(`/admin/dashboard/overview${qsOf(params)}`),
    getDashboardDrilldown: (params = {}) => bookingApi.request(`/admin/dashboard/drilldown${qsOf(params)}`),
    getReports: (params = {}) => bookingApi.request(`/admin/reports${qsOf(params)}`),
    exportReportsCsv: (params = {}) => bookingApi.request(`/admin/reports/export${qsOf(params)}`),

    archiveBranch: (id) => bookingApi.request(`/admin/branches/${id}`, { method: 'DELETE' }),
    getServiceImpact: (id) => bookingApi.request(`/admin/services/${id}/impact`),

    updateBookingItemStatus: (bookingId, itemId, payload) =>
      bookingApi.request(`/admin/bookings/${bookingId}/items/${itemId}/status`, { method: 'POST', body: payload }),
    recordItemRefund: (bookingId, itemId, payload) =>
      bookingApi.request(`/admin/bookings/${bookingId}/items/${itemId}/refund`, { method: 'POST', body: payload }),
    previewBookingChange: (bookingId, payload) =>
      bookingApi.request(`/admin/bookings/${bookingId}/change-preview`, { method: 'POST', body: payload }),
    commitBookingChange: (bookingId, payload) =>
      bookingApi.request(`/admin/bookings/${bookingId}/change`, { method: 'POST', body: payload }),
    getBookingHistory: (bookingId) => bookingApi.request(`/admin/bookings/${bookingId}/history`),

    listDues: (params = {}) => bookingApi.request(`/admin/dues${qsOf(params)}`),
    waiveDue: (bookingId, payload) => bookingApi.request(`/admin/dues/${bookingId}/waive`, { method: 'POST', body: payload }),
    listLedger: (params = {}) => bookingApi.request(`/admin/ledger${qsOf(params)}`),
    listWaivers: (params = {}) => bookingApi.request(`/admin/waivers${qsOf(params)}`),

    listMemberships: () => bookingApi.request('/admin/memberships'),
    saveMembership: (payload) => bookingApi.request('/admin/memberships', { method: 'POST', body: payload }),
    listCustomerMemberships: (params = {}) => bookingApi.request(`/admin/memberships/customers${qsOf(params)}`),
    assignCustomerMembership: (payload) => bookingApi.request('/admin/memberships/customers', { method: 'POST', body: payload }),

    getRolePermissions: () => bookingApi.request('/admin/rbac'),
    saveRolePermissions: (payload) => bookingApi.request('/admin/rbac', { method: 'POST', body: payload }),
    deleteRolePermissions: (roleKey) => bookingApi.request(`/admin/rbac/${encodeURIComponent(roleKey)}`, { method: 'DELETE' }),
    listAccessUsers: () => bookingApi.request('/admin/rbac/users'),
    saveAccessUser: (payload) => bookingApi.request('/admin/rbac/users', { method: 'POST', body: payload }),
    deleteAccessUser: (email) => bookingApi.request(`/admin/rbac/users/${encodeURIComponent(email)}`, { method: 'DELETE' }),

    archiveCustomPreset: (presetKey) =>
      bookingApi.request(`/admin/presets/${encodeURIComponent(presetKey)}`, { method: 'DELETE' }),
    exportCustomPreset: (presetKey) =>
      bookingApi.request(`/admin/presets/${encodeURIComponent(presetKey)}/export`),
    getSetupReadiness: (presetKey = '') =>
      bookingApi.request(`/admin/readiness${qsOf(presetKey ? { presetKey } : {})}`),

    getStaffEffectiveServices: (staffId, branchId = null) =>
      bookingApi.request(`/admin/staff/${encodeURIComponent(staffId)}/effective-services${qsOf(branchId ? { branchId } : {})}`),
    getStaffImpact: (staffId) =>
      bookingApi.request(`/admin/staff/${encodeURIComponent(staffId)}/impact`),
    addStaffTimeOff: (staffId, payload) =>
      bookingApi.request(`/admin/staff/${encodeURIComponent(staffId)}/time-off`, { method: 'POST', body: payload }),

    getThemes: () => bookingApi.request('/admin/themes'),
    saveTheme: (payload) => bookingApi.request('/admin/themes', { method: 'POST', body: payload }),
    rollbackTheme: (themeId, version) =>
      bookingApi.request(`/admin/themes/${encodeURIComponent(themeId)}/rollback`, { method: 'POST', body: { version } }),
    resetTheme: (payload) => bookingApi.request('/admin/themes/reset', { method: 'POST', body: payload }),

    getInventoryStatus: () => bookingApi.request('/admin/inventory/status'),
    getServiceRecipe: (serviceId, variantKey = null) =>
      bookingApi.request(`/admin/services/${encodeURIComponent(serviceId)}/recipe${qsOf(variantKey ? { variantKey } : {})}`),
    completeItemWithMaterials: (bookingId, itemId, payload) =>
      bookingApi.request(`/admin/bookings/${encodeURIComponent(bookingId)}/items/${encodeURIComponent(itemId)}/complete-with-materials`, {
        method: 'POST',
        body: payload,
      }),
  };
}
