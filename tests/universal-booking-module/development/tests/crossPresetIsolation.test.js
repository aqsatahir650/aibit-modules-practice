import test from 'node:test';
import assert from 'node:assert/strict';

import { createDevMemoryRepositories } from '../server/src/fixtures/devMemoryRepositories.js';
import { seedDatabase } from '../scripts/seed.js';
import { seedPresetCatalog } from '../scripts/seedPresetCatalog.js';
import { resolveFeaturesForPreset } from '../server/src/modules/booking/config/features.js';
import { INDUSTRY_CATALOGS } from '../server/src/modules/booking/config/industryCatalogs.js';
import { resolveOfferingConfig } from '../server/src/modules/booking/config/offeringConfig.js';
import { createPricingService } from '../server/src/modules/booking/services/pricingService.js';
import { createAvailabilityService } from '../server/src/modules/booking/services/availabilityService.js';
import { createDashboardService } from '../server/src/modules/booking/services/dashboardService.js';
import { createOperationsService } from '../server/src/modules/booking/services/operationsService.js';
import {
  resolveBookingPresetKey,
  matchesBookingPresetScope,
  buildServicePresetMap,
} from '../server/src/modules/booking/utils/presetIsolation.js';
import { addDaysToDateStr } from '../server/src/modules/booking/utils/timezone.js';
import {
  evaluateMobileServiceZone,
  formatCompositeServiceAddress,
  reverseGeocodeCoordinates,
} from '../client/src/modules/booking/utils/locationAdapter.js';

function futureWeekday(minDaysAhead = 3) {
  const base = new Date().toISOString().slice(0, 10);
  for (let i = minDaysAhead; i < minDaysAhead + 7; i += 1) {
    const ds = addDaysToDateStr(base, i);
    if (new Date(`${ds}T12:00:00Z`).getUTCDay() !== 0) return ds;
  }
  return addDaysToDateStr(base, minDaysAhead);
}

test('Cross-preset isolation: BK-DEMO-1001 stays scoped to consultation-professional and never leaks into hotel or other presets', async () => {
  const repos = createDevMemoryRepositories();
  const tenantId = 'default';
  await seedDatabase(repos, tenantId);
  const allServices = await repos.catalog.listServices(tenantId, { includeInactive: true, includeArchived: true });
  const servicePresetMap = buildServicePresetMap(allServices);

  const allBookingsRes = await repos.booking.listBookings(tenantId, { limit: 100, includeLegacy: true });
  const allBookings = allBookingsRes.items || [];
  const demo = allBookings.find((b) => b.reference_code === 'BK-DEMO-1001');
  assert.ok(demo, 'BK-DEMO-1001 demo booking must still exist');
  assert.equal(resolveBookingPresetKey(demo, servicePresetMap), 'consultation-professional');

  for (const otherPreset of ['hotel-accommodation', 'car-wash-detailing', 'car-vehicle-rental', 'equipment-rental', 'restaurant-reservations']) {
    const scopedRes = await repos.booking.listBookings(tenantId, { limit: 100, presetKey: otherPreset });
    const scoped = scopedRes.items || [];
    assert.equal(
      scoped.some((b) => b.reference_code === 'BK-DEMO-1001'),
      false,
      `BK-DEMO-1001 must NOT appear in ${otherPreset}`
    );
  }

  const consultationScopedRes = await repos.booking.listBookings(tenantId, { limit: 100, presetKey: 'consultation-professional' });
  const consultationScoped = consultationScopedRes.items || [];
  assert.equal(consultationScoped.some((b) => b.reference_code === 'BK-DEMO-1001'), true);

  // Legacy unclassified bookings remain preserved and visible in 'all' and 'legacy' views without deletion
  const legacyBooking = { id: 999999, reference_code: 'BK-LEGACY-1', items: [] };
  assert.equal(matchesBookingPresetScope(legacyBooking, 'hotel-accommodation', { servicePresetMap }), false);
  assert.equal(matchesBookingPresetScope(legacyBooking, 'all', { servicePresetMap }), true);
  assert.equal(matchesBookingPresetScope(legacyBooking, 'legacy', { servicePresetMap }), true);
  assert.equal(matchesBookingPresetScope(legacyBooking, 'hotel-accommodation', { servicePresetMap, includeLegacy: true }), true);
});

test('Dashboard overview isolates bookings and metrics strictly by active preset', async () => {
  const repos = createDevMemoryRepositories();
  const tenantId = 'default';
  await seedDatabase(repos, tenantId);
  await repos.core.upsertSetting(tenantId, 'industryPreset', 'hotel-accommodation');
  const dashboardService = createDashboardService({ repos });

  const hotelDash = await dashboardService.getOverview(tenantId, {
    presetKey: 'hotel-accommodation',
    features: resolveFeaturesForPreset('hotel-accommodation'),
  });
  const totalHotelBookings = Number(hotelDash?.summary?.totalBookings ?? 0);
  assert.equal(totalHotelBookings, 0, 'Hotel dashboard should not count consultation BK-DEMO-1001');
});

test('Car wash catalog & offering config use wash terminology, staff-free default, and target-aware block reasons', () => {
  const cfg = resolveOfferingConfig('car-wash-detailing');
  assert.equal(cfg.entitySingular, 'Wash Service');
  assert.equal(cfg.defaultRequiresStaff, false);
  assert.ok(cfg.placeholders?.offeringName && !cfg.placeholders.offeringName.toLowerCase().includes('hydra facial'));
  assert.ok(Array.isArray(cfg.blockReasons?.resource) && cfg.blockReasons.resource.length >= 2);
});

test('Vehicle & equipment rental catalogs use fixed daily pricing and calculate accurate daily totals', async () => {
  for (const key of ['car-vehicle-rental', 'equipment-rental']) {
    const catalog = INDUSTRY_CATALOGS[key];
    assert.ok(catalog, `${key} catalog must exist`);
    for (const svc of catalog.services) {
      assert.notEqual(svc.pricing_type, 'per_night', `${key} service "${svc.name}" must not use per_night pricing`);
      assert.equal(svc.pricing_type, 'fixed');
      assert.equal(svc.reservation_unit, 'day');
    }
  }

  const repos = createDevMemoryRepositories();
  const tenantId = 'default';
  await seedDatabase(repos, tenantId);
  const branches = await repos.branch.listBranches(tenantId, { includeInactive: false });
  const branch = branches[0];
  await seedPresetCatalog(repos, tenantId, 'car-vehicle-rental', { force: true });
  const services = await repos.catalog.listServices(tenantId, { includeInactive: true });
  const economyCar = services.find(
    (s) => s.code === 'VR-ECO' || (s.preset_key === 'car-vehicle-rental' && Number(s.price_minor) === 4500) || (s.name === 'Economy car' && Number(s.price_minor) === 4500)
  );
  assert.ok(economyCar, 'Expected a $45/day rental vehicle in seeded car-vehicle-rental catalog');

  const pricingService = createPricingService({
    repos,
    features: resolveFeaturesForPreset('car-vehicle-rental'),
    settings: {},
  });
  const pickup = futureWeekday(3);
  const ret = addDaysToDateStr(pickup, 2);
  const quote = await pricingService.calculateQuote(tenantId, {
    branchId: branch.id,
    items: [{ serviceId: economyCar.id, checkinDate: pickup, checkoutDate: ret, roomsCount: 1 }],
    checkinDate: pickup,
    checkoutDate: ret,
    nightsCount: 2,
    roomsCount: 1,
  });
  assert.equal(quote.subtotalMinor, 9000, '$45/day × 2 days must equal $90.00 subtotal (9000 minor)');
});

test('Restaurant table reservations return real available slots across ALL active branches including secondary branch', async () => {
  const repos = createDevMemoryRepositories();
  const tenantId = 'default';
  await seedDatabase(repos, tenantId);
  const branches = await repos.branch.listBranches(tenantId, { includeInactive: false });
  await repos.core.upsertSetting(tenantId, 'industryPreset', 'restaurant-reservations');
  await seedPresetCatalog(repos, tenantId, 'restaurant-reservations', { force: true });

  const services = await repos.catalog.listServices(tenantId, { includeInactive: false });
  const standardTable = services.find(
    (s) => (s.preset_key === 'restaurant-reservations' || s.name?.toLowerCase().includes('table')) && Number(s.price_minor) === 0
  );
  assert.ok(standardTable, 'Expected a free ($0) restaurant table reservation service');

  const availabilityService = createAvailabilityService({
    repos,
    features: resolveFeaturesForPreset('restaurant-reservations'),
    settings: {},
  });
  const dateStr = futureWeekday(3);
  for (const br of branches) {
    const result = await availabilityService.getAvailableSlots(tenantId, {
      branchId: br.id,
      serviceId: standardTable.id,
      date: dateStr,
    });
    const slots = Array.isArray(result) ? result : result?.slots || [];
    assert.ok(
      slots.length > 0,
      `Restaurant branch "${br.name}" (id=${br.id}) must return real open table slots`
    );
  }
});

test('Branch lifecycle impact check protects the last active branch and reports dependencies', async () => {
  const repos = createDevMemoryRepositories();
  const tenantId = 'default';
  await seedDatabase(repos, tenantId);
  const branches = await repos.branch.listBranches(tenantId, { includeInactive: false });
  const ops = createOperationsService({ repos });

  const impact = await ops.checkBranchArchiveImpact(tenantId, branches[0].id);
  assert.equal(typeof impact.canArchive, 'boolean');
  assert.equal(typeof impact.canDeactivate, 'boolean');
  assert.equal(typeof impact.isLastActiveBranch, 'boolean');
  assert.equal(typeof impact.activeStaffCount, 'number');
  assert.equal(typeof impact.activeResourcesCount, 'number');

  // If we deactivate all other branches, the remaining active branch must be protected
  for (const other of branches.slice(1)) {
    await repos.branch.saveBranch(tenantId, { ...other, status: 'inactive', is_active: 0 });
  }
  const lastImpact = await ops.checkBranchArchiveImpact(tenantId, branches[0].id);
  assert.equal(lastImpact.isLastActiveBranch, true);
  assert.equal(lastImpact.canArchive, false);
  assert.equal(lastImpact.canDeactivate, false);
});

test('Mobile location adapter works cleanly with no hardcoded credentials and graceful manual fallback', async () => {
  const fallback = await reverseGeocodeCoordinates({ lat: 40.7128, lng: -74.006 });
  assert.equal(fallback.providerConfigured, false);
  assert.equal(fallback.resolved, false);
  assert.equal(fallback.coordinates.lat, 40.7128);

  const composed = formatCompositeServiceAddress({
    street: '123 Main St',
    apartment: '4B',
    city: 'New York',
    postalCode: '10001',
    landmark: 'Near clock tower',
  });
  assert.ok(composed.includes('123 Main St'));
  assert.ok(composed.includes('Apt/Suite: 4B'));
  assert.ok(composed.includes('Near clock tower'));

  const zone = evaluateMobileServiceZone({ addressText: composed, settings: {} });
  assert.equal(zone.status, 'pending_review');
});
