import test from 'node:test';
import assert from 'node:assert/strict';
import mysql from 'mysql2/promise';
import '../scripts/loadEnv.js';
import { runMigrations, listAvailableMigrationFiles } from '../scripts/migrate.js';
import { seedDatabase } from '../scripts/seed.js';
import { createMysqlRepositories } from '../server/src/modules/booking/repositories/index.js';
import { createBookingModule } from '../server/src/modules/booking/index.js';
import { localDateTimeToUtc, addDaysToDateStr } from '../server/src/modules/booking/utils/timezone.js';

const hasMysqlConfig = Boolean(process.env.TEST_MYSQL_HOST || process.env.MYSQL_HOST);

test(
  '28. Real MySQL2 InnoDB migrations, repeat idempotency, policy columns, seed, and concurrent FOR UPDATE lock test',
  { skip: !hasMysqlConfig ? 'MySQL server credentials (MYSQL_HOST / TEST_MYSQL_HOST) not available in environment.' : false },
  async () => {
    const tablePrefix = `test_bk_${Date.now().toString().slice(-6)}_`;
    const pool = mysql.createPool({
      host: process.env.TEST_MYSQL_HOST || process.env.MYSQL_HOST,
      port: Number(process.env.TEST_MYSQL_PORT || process.env.MYSQL_PORT || 3306),
      user: process.env.TEST_MYSQL_USER || process.env.MYSQL_USER || 'root',
      password: process.env.TEST_MYSQL_PASSWORD || process.env.MYSQL_PASSWORD || '',
      database: process.env.TEST_MYSQL_DATABASE || process.env.MYSQL_DATABASE || 'universal_booking',
      waitForConnections: true,
      connectionLimit: 10,
      timezone: 'Z',
    });

    try {
      const available = await listAvailableMigrationFiles();
      const applied = await runMigrations({ pool, tablePrefix });
      assert.equal(applied.length, available.length, `Expected all ${available.length} migrations to apply.`);

      // Repeat execution must be a no-op (idempotent)
      const secondRun = await runMigrations({ pool, tablePrefix });
      assert.equal(secondRun.length, 0, 'Repeat migration run should apply 0 migrations.');

      // Verify migration 019 advance-payment policy columns actually exist
      const [cols] = await pool.query(`SHOW COLUMNS FROM \`${tablePrefix}policies\``);
      const colNames = new Set(cols.map((c) => c.Field));
      for (const expectedCol of [
        'advance_payment_mode',
        'deposit_fixed_minor',
        'deposit_calculation_base',
        'deposit_min_minor',
        'deposit_max_minor',
        'allow_pay_at_location',
        'allow_cash_for_deposit',
        'deposit_refundable',
        'no_show_fee_bps',
        'reschedule_fee_minor',
        'refund_deadline_hours',
      ]) {
        assert.ok(colNames.has(expectedCol), `Missing expected policy column: ${expectedCol}`);
      }

      const repos = createMysqlRepositories({ pool, tablePrefix });
      const seeded = await seedDatabase(repos, 'default');
      const mod = createBookingModule({ pool, tablePrefix });

      // Persist & read back new policy fields on real MySQL
      const policyId = await repos.core.savePolicy('default', {
        name: 'Test Advance Payment Policy',
        auto_confirm: true,
        advance_payment_mode: 'fixed',
        deposit_fixed_minor: 2500,
        deposit_calculation_base: 'subtotal',
        deposit_min_minor: 1000,
        deposit_max_minor: 10000,
        allow_pay_at_location: true,
        allow_cash_for_deposit: false,
        deposit_refundable: true,
        no_show_fee_bps: 5000,
        reschedule_fee_minor: 500,
        refund_deadline_hours: 48,
      });
      const policies = await repos.core.listPolicies('default');
      const savedPolicy = policies.find((p) => Number(p.id) === Number(policyId));
      assert.equal(savedPolicy.advance_payment_mode, 'fixed');
      assert.equal(Number(savedPolicy.deposit_fixed_minor), 2500);
      assert.equal(Number(savedPolicy.no_show_fee_bps), 5000);
      assert.equal(Number(savedPolicy.refund_deadline_hours), 48);

      const day = addDaysToDateStr(new Date().toISOString().slice(0, 10), 10);
      const startAt = localDateTimeToUtc(day, '10:00:00', 'America/New_York').toISOString();

      const results = await Promise.allSettled(
        Array.from({ length: 4 }, (_, i) =>
          mod.services.bookingService.createBooking(
            'default',
            {
              branchId: seeded.branches[0],
              serviceId: seeded.services[1],
              staffId: seeded.staff[0],
              startAt,
              customer: {
                firstName: `Race${i}`,
                lastName: 'Tester',
                email: `race${i}@example.invalid`,
                consentAccepted: true,
              },
            },
            { actorRole: 'customer', customerId: `race_cust_${i}` }
          )
        )
      );

      assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
      assert.equal(results.filter((r) => r.status === 'rejected').length, 3);
    } finally {
      await pool.end();
    }
  }
);
