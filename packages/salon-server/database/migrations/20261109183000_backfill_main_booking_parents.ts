import type { Knex } from "knex";
import { MainBookingService } from "../../src/modules/appointments/main-booking.service.js";
import { ReferenceService } from "../../src/modules/shared/reference.service.js";

/**
 * Repair appointments that were confirmed from card payment holds without a SING/BUN parent.
 * Create path skips main_bookings while is_payment_hold=1; older confirmHold/webhook
 * paths never attached the parent afterward.
 */
export async function up(knex: Knex): Promise<void> {
  const references = new ReferenceService(knex);
  const mainBookings = new MainBookingService(knex, references);
  const result = await mainBookings.backfillMissingParents();
  console.log(
    `[migration] backfill_main_booking_parents: groups=${result.groups} singles=${result.singles}`,
  );
}

export async function down(_knex: Knex): Promise<void> {
  // Irreversible data repair — parents remain.
}
