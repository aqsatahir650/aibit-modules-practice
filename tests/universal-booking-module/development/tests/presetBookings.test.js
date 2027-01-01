import test from 'node:test';
import assert from 'node:assert/strict';

import { createBookingModule } from '../server/src/modules/booking/index.js';
import { createDevMemoryRepositories } from '../server/src/fixtures/devMemoryRepositories.js';
import { seedDatabase } from '../scripts/seed.js';
import { seedPresetCatalog } from '../scripts/seedPresetCatalog.js';
import { BUILTIN_PRESETS } from '../server/src/modules/booking/config/presets.js';
import { resolveFeaturesForPreset } from '../server/src/modules/booking/config/features.js';
import { addDaysToDateStr } from '../server/src/modules/booking/utils/timezone.js';

function futureWeekday(minDaysAhead = 4) {
  const base = new Date().toISOString().slice(0, 10);
  for (let i = minDaysAhead; i < minDaysAhead + 10; i += 1) {
    const ds = addDaysToDateStr(base, i);
    if (new Date(`${ds}T12:00:00Z`).getUTCDay() !== 0) return ds;
  }
  return addDaysToDateStr(base, minDaysAhead);
}

function unwrapSlots(result) {
  if (Array.isArray(result)) return result;
  if (Array.isArray(result?.slots)) return result.slots;
  return [];
}

test('booking creation, availability, and pricing succeed across all 16 industry presets', async () => {
  assert.equal(BUILTIN_PRESETS.length, 16);

  for (const [index, preset] of BUILTIN_PRESETS.entries()) {
    const repos = createDevMemoryRepositories();
    const seeded = await seedDatabase(repos, 'default');
    const branchId = seeded.branches[0];
    await repos.core.upsertSetting('default', 'industryPreset', preset.presetKey);
    await seedPresetCatalog(repos, 'default', preset.presetKey, { force: true });

    const mod = createBookingModule({
      repositories: repos,
      features: resolveFeaturesForPreset(preset.presetKey),
    });

    const services = await repos.catalog.listServices('default', {
      branchId,
      presetKey: preset.presetKey,
      includeInactive: false,
    });
    assert.ok(services.length > 0, `${preset.presetKey} must expose seeded services`);

    const overnightService = services.find((s) => s.booking_mode === 'overnight');
    const groupService = services.find((s) => s.booking_mode === 'group');
    const appointmentService =
      services.find((s) => !['overnight', 'group'].includes(s.booking_mode)) || services[0];

    const customer = {
      firstName: 'Preset',
      lastName: `Guest${index + 1}`,
      email: `preset${index + 1}@example.invalid`,
      consentAccepted: true,
      customFields: {
        propertyType: 'House',
        vehicleType: 'SUV / Crossover',
        vehicleMakeModel: 'Test Vehicle',
        licenseNumber: 'TEST-LIC',
        driverOption: 'Self-drive',
      },
    };
    const actor = { actorRole: 'customer', customerId: `preset_cust_${index + 1}` };

    if (overnightService) {
      const checkinDate = futureWeekday(8 + index);
      const checkoutDate = addDaysToDateStr(checkinDate, 2);
      const availability = await mod.services.availabilityService.checkOvernightAvailability('default', {
        branchId,
        serviceId: overnightService.id,
        checkinDate,
        checkoutDate,
      });
      assert.ok(
        availability?.available !== false && (availability?.nightsCount || availability?.availableRooms || 1),
        `${preset.presetKey} overnight availability failed: ${JSON.stringify(availability)}`
      );
      const quote = await mod.services.pricingService.calculateQuote('default', {
        branchId,
        items: [{ serviceId: overnightService.id, checkinDate, checkoutDate, roomsCount: 1 }],
        checkinDate,
        checkoutDate,
      });
      assert.ok(Number(quote.totalMinor) >= 0, `${preset.presetKey} overnight quote missing total`);
      const created = await mod.services.bookingService.createBooking(
        'default',
        {
          branchId,
          serviceId: overnightService.id,
          checkinDate,
          checkoutDate,
          customer,
        },
        actor
      );
      assert.ok(created?.booking?.id, `${preset.presetKey} overnight booking was not created`);
      continue;
    }

    if (groupService && repos.groups?.listSessions) {
      const sessions = await repos.groups.listSessions('default', { branchId, serviceId: groupService.id });
      if (sessions.length > 0) {
        const quote = await mod.services.pricingService.calculateQuote('default', {
          branchId,
          items: [{ serviceId: groupService.id, groupSessionId: sessions[0].id, quantity: 1 }],
        });
        assert.ok(Number(quote.totalMinor) >= 0, `${preset.presetKey} group quote missing total`);
        const created = await mod.services.bookingService.createBooking(
          'default',
          {
            branchId,
            items: [{ serviceId: groupService.id, groupSessionId: sessions[0].id, quantity: 1 }],
            customer,
          },
          actor
        );
        assert.ok(created?.booking?.id, `${preset.presetKey} group booking was not created`);
        continue;
      }
    }

    const staff = await repos.staff.listStaff('default', { branchId, presetKey: preset.presetKey });
    const staffId = appointmentService.requires_staff ? staff[0]?.id || null : null;
    const date = futureWeekday(6 + index);
    const slots = unwrapSlots(
      await mod.services.availabilityService.getAvailableSlots('default', {
        branchId,
        serviceId: appointmentService.id,
        date,
        staffId,
        partySize: preset.presetKey === 'restaurant-reservations' ? 2 : 1,
      })
    );
    assert.ok(slots.length > 0, `${preset.presetKey} must return real availability slots`);
    const quote = await mod.services.pricingService.calculateQuote('default', {
      branchId,
      items: [{ serviceId: appointmentService.id, staffId, startAt: slots[0].startAt }],
    });
    assert.ok(Number(quote.totalMinor) >= 0, `${preset.presetKey} quote missing total`);
    const created = await mod.services.bookingService.createBooking(
      'default',
      {
        branchId,
        serviceId: appointmentService.id,
        staffId,
        resourceId: slots[0].resourceId || slots[0].resource_id || null,
        startAt: slots[0].startAt,
        partySize: preset.presetKey === 'restaurant-reservations' ? 2 : 1,
        customer,
      },
      actor
    );
    assert.ok(created?.booking?.id, `${preset.presetKey} appointment booking was not created`);
  }
});
