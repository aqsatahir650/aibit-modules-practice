import { evaluateStaffServiceEligibility } from './eligibilityService.js';

/**
 * Industry-aware Setup Readiness Checklist evaluator.
 * Detects incomplete business/branch/preset configuration and returns actionable items
 * pointing admins directly to the relevant configuration screen.
 */
export async function evaluateSetupReadiness({
  tenantId,
  repos,
  presetKey,
  preset,
  features = {},
  paymentProvider = null,
  inventoryProvider = null,
  notificationProvider = null,
}) {
  const bm = preset?.bookingModels || {};
  const requiresStaff = Boolean(features['staff-scheduling'] && bm.staffBased !== false);
  const requiresResources = Boolean(features['resource-management'] && bm.resourceBased === true);
  const checks = [];

  const [branches, policies, categories, services, staff, resources] = await Promise.all([
    repos.branch.listBranches(tenantId, { activeOnly: true }),
    repos.core.listPolicies(tenantId),
    repos.catalog.listCategories(tenantId, { activeOnly: true, presetKey }),
    repos.catalog.listServices(tenantId, { includeInactive: false, presetKey }),
    repos.staff.listStaff(tenantId, { activeOnly: true, presetKey }),
    repos.resource.listResources(tenantId, { activeOnly: true, presetKey }),
  ]);

  // 1. Preset status (block draft presets from going live)
  if (preset?.status === 'draft') {
    checks.push({
      id: 'preset_status',
      label: 'Activate Preset',
      status: 'error',
      tab: 'presets',
      message: `Preset "${preset.name}" is saved as a draft. Activate it before accepting customer bookings.`,
    });
  }

  // 2. Active branch
  checks.push({
    id: 'branches',
    label: 'Active Locations & Hours',
    status: branches.length > 0 ? 'ready' : 'error',
    tab: 'branches',
    message:
      branches.length > 0
        ? `${branches.length} active location${branches.length === 1 ? '' : 's'} configured.`
        : 'Create at least one active location with operating hours.',
  });

  // 3. Policies
  checks.push({
    id: 'policies',
    label: 'Booking & Cancellation Policies',
    status: policies.length > 0 ? 'ready' : 'warning',
    tab: 'settings',
    message:
      policies.length > 0
        ? `${policies.length} polic${policies.length === 1 ? 'y' : 'ies'} configured.`
        : 'Add a default booking policy to control lead time, cancellation deadlines, and deposits.',
  });

  // 4. Categories
  checks.push({
    id: 'categories',
    label: 'Service Categories',
    status: categories.length > 0 ? 'ready' : 'warning',
    tab: 'catalog',
    message:
      categories.length > 0
        ? `${categories.length} active categor${categories.length === 1 ? 'y' : 'ies'}.`
        : 'Create categories to organize your offerings cleanly.',
  });

  // 5. Bookable Services & Pricing
  const invalidServices = services.filter((s) => Number(s.duration_minutes || 0) < 5 || Number(s.price_minor ?? -1) < 0);
  checks.push({
    id: 'services',
    label: 'Services, Pricing & Duration',
    status: services.length === 0 ? 'error' : invalidServices.length > 0 ? 'error' : 'ready',
    tab: 'catalog',
    message:
      services.length === 0
        ? 'No active services exist for this preset yet. Create offerings or clone a base preset catalog.'
        : invalidServices.length > 0
        ? `${invalidServices.length} service(s) have invalid price or duration settings.`
        : `${services.length} bookable offering${services.length === 1 ? '' : 's'} configured.`,
  });

  // 6. Professionals & Schedules (ONLY when preset requires staff!)
  if (requiresStaff) {
    const missingServices = [];
    const missingShifts = [];
    const missingBranches = [];
    for (const st of staff) {
      if (!st.branchIds || st.branchIds.length === 0) missingBranches.push(st.display_name);
      const anyEligible = services.some((sv) => evaluateStaffServiceEligibility(st, sv).eligible);
      if (services.length > 0 && !anyEligible) missingServices.push(st.display_name);
      if (!st.shifts || st.shifts.length === 0) missingShifts.push(st.display_name);
    }

    checks.push({
      id: 'staff_profiles',
      label: 'Professionals & Assignments',
      status: staff.length === 0 ? 'error' : missingServices.length > 0 || missingBranches.length > 0 ? 'warning' : 'ready',
      tab: 'staff',
      message:
        staff.length === 0
          ? 'No active professionals configured for this staff-based preset.'
          : missingBranches.length > 0
          ? `No branch assigned for: ${missingBranches.join(', ')}.`
          : missingServices.length > 0
          ? `No eligible services assigned for: ${missingServices.join(', ')}.`
          : `${staff.length} professional${staff.length === 1 ? '' : 's'} configured with valid assignments.`,
    });

    checks.push({
      id: 'staff_schedules',
      label: 'Weekly Shifts & Breaks',
      status: staff.length === 0 ? 'warning' : missingShifts.length > 0 ? 'warning' : 'ready',
      tab: 'staff',
      message:
        staff.length === 0
          ? 'Add professionals first to configure working shifts.'
          : missingShifts.length > 0
          ? `No working schedule set for: ${missingShifts.join(', ')}. They will not appear as bookable.`
          : 'All active professionals have working schedules.',
    });
  }

  // 7. Resources (ONLY when preset requires resources!)
  if (requiresResources) {
    checks.push({
      id: 'resources',
      label: 'Bookable Resources / Inventory',
      status: resources.length > 0 ? 'ready' : 'error',
      tab: 'resources',
      message:
        resources.length > 0
          ? `${resources.length} active unit${resources.length === 1 ? '' : 's'} available.`
          : 'This preset requires at least one active resource (room, bay, vehicle, court, or station).',
    });
  }

  // 8. Optional Payments
  const paymentConfigured = Boolean(paymentProvider?.isConfigured || paymentProvider?.isLiveConfigured);
  checks.push({
    id: 'payments',
    label: 'Payment Provider',
    status: paymentConfigured ? 'ready' : 'info',
    tab: 'settings',
    message: paymentConfigured
      ? `Online payments active via ${paymentProvider.name}.`
      : 'No electronic payment provider configured. Manual / pay-at-location bookings remain fully functional.',
  });

  // 9. Optional Inventory Integration
  checks.push({
    id: 'inventory_integration',
    label: 'Inventory Integration (Optional)',
    status: inventoryProvider?.isInstalled ? 'ready' : 'info',
    tab: 'settings',
    message: inventoryProvider?.isInstalled
      ? `Connected to ${inventoryProvider.name} for service recipes and consumption tracking.`
      : 'Inventory module not installed. Service completion works normally without stock deduction.',
  });

  // 10. Optional Notifications
  checks.push({
    id: 'notifications',
    label: 'Notifications Delivery',
    status: notificationProvider?.isLiveConfigured ? 'ready' : 'info',
    tab: 'settings',
    message: notificationProvider?.isLiveConfigured
      ? `Email notifications configured via ${notificationProvider.name}.`
      : 'Notifications queue to outbox (live SMTP provider not configured).',
  });

  const errorCount = checks.filter((c) => c.status === 'error').length;
  const warningCount = checks.filter((c) => c.status === 'warning').length;
  const readyCount = checks.filter((c) => c.status === 'ready').length;

  return {
    presetKey,
    canAcceptBookings: errorCount === 0,
    summary: {
      readyCount,
      warningCount,
      errorCount,
      total: checks.length,
    },
    checks,
  };
}
