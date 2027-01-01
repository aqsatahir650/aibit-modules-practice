import './loadEnv.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { validateTablePrefix } from '../server/src/modules/booking/utils/tablePrefix.js';
import { isExecutedAsMain } from './isMain.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(__dirname, '../migrations');

export const MIGRATION_FEATURE_MAP = {
  '001_shared_core.sql': 'shared-core',
  '002_multi_branch.sql': 'multi-branch',
  '003_service_management.sql': 'service-management',
  '004_staff_scheduling.sql': 'staff-scheduling',
  '005_resource_management.sql': 'resource-management',
  '006_appointment_booking.sql': 'appointment-booking',
  '007_recurring_bookings.sql': 'recurring-bookings',
  '008_package_booking.sql': 'package-booking',
  '009_group_bookings.sql': 'group-bookings',
  '010_waiting_list.sql': 'waiting-list',
  '011_booking_discounts.sql': 'booking-discounts',
  '012_payment_integration.sql': 'payment-integration',
  '013_booking_reminders.sql': 'booking-reminders',
  '014_google_calendar.sql': 'google-calendar',
  '015_universal_extensions.sql': 'shared-core',
  '016_preset_catalog_scoping.sql': 'shared-core',
  '017_taxes_fees_and_catalog_ux.sql': 'shared-core',
  '018_hq_ledger_dues_cart_and_visits.sql': 'shared-core',
  '019_policy_fields_reviews_favorites_and_events.sql': 'shared-core',
  '020_staff_eligibility_themes_presets_and_recipes.sql': 'shared-core',
  '021_branch_config_overrides.sql': 'shared-core',
};

const REQUIRED_MIGRATIONS = new Set([
  '001_shared_core.sql',
  '002_multi_branch.sql',
  '003_service_management.sql',
  '006_appointment_booking.sql',
  '015_universal_extensions.sql',
  '016_preset_catalog_scoping.sql',
  '017_taxes_fees_and_catalog_ux.sql',
  '018_hq_ledger_dues_cart_and_visits.sql',
  '019_policy_fields_reviews_favorites_and_events.sql',
  '020_staff_eligibility_themes_presets_and_recipes.sql',
  '021_branch_config_overrides.sql',
]);

/**
 * Quote- and comment-aware SQL statement splitter.
 * Preserves every valid SQL statement even when preceded by line (`--`, `#`)
 * or block comments, and ignores semicolons inside quotes or comments.
 */
export function splitSqlStatements(sql) {
  const statements = [];
  let current = '';
  let i = 0;
  const len = sql.length;
  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;
  let inLineComment = false;
  let inBlockComment = false;

  while (i < len) {
    const ch = sql[i];
    const next = i + 1 < len ? sql[i + 1] : '';

    if (inLineComment) {
      if (ch === '\n') {
        inLineComment = false;
        current += '\n';
      }
      i += 1;
      continue;
    }

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i += 2;
      } else {
        i += 1;
      }
      continue;
    }

    if (inSingle) {
      current += ch;
      if (ch === '\\' && next) {
        current += next;
        i += 2;
        continue;
      }
      if (ch === "'" && next === "'") {
        current += next;
        i += 2;
        continue;
      }
      if (ch === "'") inSingle = false;
      i += 1;
      continue;
    }

    if (inDouble) {
      current += ch;
      if (ch === '\\' && next) {
        current += next;
        i += 2;
        continue;
      }
      if (ch === '"' && next === '"') {
        current += next;
        i += 2;
        continue;
      }
      if (ch === '"') inDouble = false;
      i += 1;
      continue;
    }

    if (inBacktick) {
      current += ch;
      if (ch === '`' && next === '`') {
        current += next;
        i += 2;
        continue;
      }
      if (ch === '`') inBacktick = false;
      i += 1;
      continue;
    }

    // Outside quotes and comments
    if (ch === '-' && next === '-' && (i + 2 >= len || /\s/.test(sql[i + 2]))) {
      inLineComment = true;
      i += 2;
      continue;
    }
    if (ch === '#') {
      inLineComment = true;
      i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i += 2;
      continue;
    }

    if (ch === "'") {
      inSingle = true;
      current += ch;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      current += ch;
      i += 1;
      continue;
    }
    if (ch === '`') {
      inBacktick = true;
      current += ch;
      i += 1;
      continue;
    }

    if (ch === ';') {
      const trimmed = current.trim();
      if (trimmed.length > 0) statements.push(trimmed);
      current = '';
      i += 1;
      continue;
    }

    current += ch;
    i += 1;
  }

  const tail = current.trim();
  if (tail.length > 0) statements.push(tail);
  return statements;
}

export async function listAvailableMigrationFiles() {
  const entries = await fs.readdir(MIGRATIONS_DIR);
  return entries.filter((f) => f.endsWith('.sql')).sort();
}

export function selectMigrationsForFeatures(enabledFeatures = null, availableFiles = null) {
  const files = availableFiles ? [...availableFiles].sort() : Object.keys(MIGRATION_FEATURE_MAP).sort();
  if (!enabledFeatures) return files;
  return files.filter((file) => {
    if (REQUIRED_MIGRATIONS.has(file)) return true;
    const feat = MIGRATION_FEATURE_MAP[file] || 'shared-core';
    if (feat === 'shared-core') return true;
    return enabledFeatures[feat] === true;
  });
}

function isIgnorableUpgradeError(err, statement = '') {
  const code = err?.code || '';
  const isCreateTable = /^\s*CREATE\s+TABLE/i.test(statement);
  // CREATE TABLE IF NOT EXISTS already covers re-runs. Duplicate FK/constraint
  // names must fail loudly so a second table prefix cannot skip missing tables.
  if (isCreateTable) {
    return code === 'ER_TABLE_EXISTS_ERROR';
  }
  return (
    code === 'ER_TABLE_EXISTS_ERROR' ||
    code === 'ER_DUP_FIELDNAME' ||
    code === 'ER_DUP_KEYNAME' ||
    code === 'ER_FK_DUP_NAME'
  );
}

export async function runMigrations({ pool, tablePrefix = 'booking_', features = null }) {
  const prefix = validateTablePrefix(tablePrefix);
  const availableFiles = await listAvailableMigrationFiles();
  const selected = selectMigrationsForFeatures(features, availableFiles);

  const conn = await pool.getConnection();
  try {
    // Ensure migration tracking table exists first using the comment-aware splitter
    const coreSql = (await fs.readFile(path.join(MIGRATIONS_DIR, '001_shared_core.sql'), 'utf8')).replaceAll(
      '{{PREFIX}}',
      prefix
    );
    for (const stmt of splitSqlStatements(coreSql)) {
      await conn.query(stmt);
    }

    const [appliedRows] = await conn.query(`SELECT version FROM \`${prefix}schema_migrations\``);
    const appliedSet = new Set(appliedRows.map((r) => r.version));

    const executed = [];
    for (const file of selected) {
      if (appliedSet.has(file)) continue;
      const raw = await fs.readFile(path.join(MIGRATIONS_DIR, file), 'utf8');
      const sql = raw.replaceAll('{{PREFIX}}', prefix);
      const checksum = crypto.createHash('sha256').update(sql).digest('hex');

      const statements = splitSqlStatements(sql);
      for (const stmt of statements) {
        try {
          await conn.query(stmt);
        } catch (err) {
          // Only tolerate idempotent DDL re-application when upgrading partially migrated schemas
          if (isIgnorableUpgradeError(err, stmt) && /^\s*(CREATE|ALTER)\s+TABLE/i.test(stmt)) {
            continue;
          }
          throw new Error(`Migration ${file} failed on statement:\n${stmt.slice(0, 240)}\nCause: ${err.message}`);
        }
      }

      await conn.query(
        `INSERT INTO \`${prefix}schema_migrations\` (version, feature_id, checksum)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE checksum = VALUES(checksum)`,
        [file, MIGRATION_FEATURE_MAP[file] || 'shared-core', checksum]
      );
      executed.push(file);
    }
    return executed;
  } finally {
    conn.release();
  }
}

if (isExecutedAsMain(import.meta.url)) {
  const pool = mysql.createPool({
    host: process.env.MYSQL_HOST || '127.0.0.1',
    port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER || 'root',
    password: process.env.MYSQL_PASSWORD || '',
    database: process.env.MYSQL_DATABASE || 'universal_booking',
    multipleStatements: false,
  });

  runMigrations({
    pool,
    tablePrefix: process.env.BOOKING_TABLE_PREFIX || 'booking_',
  })
    .then((executed) => {
      console.log('Applied migrations:', executed.length ? executed.join(', ') : 'up to date');
      return pool.end();
    })
    .catch((err) => {
      console.error('Migration failed:', err);
      process.exit(1);
    });
}
