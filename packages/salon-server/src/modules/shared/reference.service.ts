import type { Knex } from "knex";
import { errors } from "../../common/errors/app-error.js";
import { currentYearMonth } from "../../common/time.js";
import { REFERENCE_PREFIX } from "../../config/constants.js";

const REFERENCE_LOOKUP: Partial<Record<keyof typeof REFERENCE_PREFIX, { table: string; column: string }>> = {
  appointment: { table: "appointments", column: "reference_id" },
  payment: { table: "appointments", column: "payment_reference_id" },
  customer: { table: "profiles", column: "reference_id" },
  professional: { table: "professionals", column: "reference_id" },
  salon: { table: "salons", column: "reference_id" },
  service: { table: "services", column: "reference_id" },
  category: { table: "service_categories", column: "reference_id" },
  review: { table: "reviews", column: "reference_id" },
  support: { table: "support_requests", column: "reference_id" },
  booking_single: { table: "main_bookings", column: "reference_id" },
  booking_bundle: { table: "main_bookings", column: "reference_id" },
  main_booking: { table: "main_bookings", column: "reference_id" },
};

export class ReferenceService {
  constructor(private readonly db: Knex) {}

  async next(scope: keyof typeof REFERENCE_PREFIX, trx?: Knex | Knex.Transaction) {
    const client = trx ?? this.db;
    const { year, month } = currentYearMonth();
    const prefix = REFERENCE_PREFIX[scope];
    if (!prefix) throw errors.internal(`Unknown reference scope: ${String(scope)}`);

    const lookup = REFERENCE_LOOKUP[scope];
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const result = await client.raw(
        `INSERT INTO reference_counters (scope, year, month, last_number)
         VALUES (?, ?, ?, LAST_INSERT_ID(1))
         ON DUPLICATE KEY UPDATE last_number = LAST_INSERT_ID(last_number + 1)`,
        [scope, year, month],
      );
      const header = Array.isArray(result) ? result[0] : result;
      const number = Number(header?.insertId ?? 0) || 1;
      const referenceId = formatRef(prefix, year, month, number);
      if (!lookup) return { year, month, number, referenceId };
      const taken = await client(lookup.table).where(lookup.column, referenceId).first();
      if (!taken) return { year, month, number, referenceId };
    }

    throw errors.internal("Could not allocate a unique reference id. Please try again.");
  }
}

function formatRef(prefix: string, year: number, month: number, number: number) {
  return `${prefix}-${year}${String(month).padStart(2, "0")}-${String(number).padStart(4, "0")}`;
}
