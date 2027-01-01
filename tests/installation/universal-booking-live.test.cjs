'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const CLI = path.join(ROOT, 'packages', 'module-cli', 'bin', 'manage.js');
const REGISTRY_DIR = path.join(ROOT, 'packages', 'module-registry', 'registry');
const DATABASE = process.env.TEST_MYSQL_DATABASE || 'aibit_ub_disposable_20261231';

function writeJson(file, data) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

function createClient(root) {
    const frontend = path.join(root, 'client');
    const backend = path.join(root, 'server');
    fs.mkdirSync(path.join(frontend, 'src'), { recursive: true });
    fs.mkdirSync(path.join(backend, 'src'), { recursive: true });
    writeJson(path.join(frontend, 'package.json'), {
        name: 'booking-client',
        private: true,
        type: 'module',
        dependencies: {
            react: '19.0.1',
            'react-dom': '19.0.1',
            vite: '6.0.0',
            'lucide-react': '0.546.0'
        }
    });
    fs.writeFileSync(path.join(frontend, 'src', 'App.jsx'), 'export default function App() { return <div>Client</div>; }\n');
    fs.writeFileSync(path.join(frontend, 'src', 'main.jsx'), "import { createRoot } from 'react-dom/client';\nimport App from './App.jsx';\ncreateRoot(document.getElementById('root')).render(<App />);\n");
    writeJson(path.join(backend, 'package.json'), {
        name: 'booking-server',
        private: true,
        type: 'module',
        dependencies: {
            express: '4.21.2',
            mysql2: '3.14.0',
            cors: '2.8.5',
            dotenv: '17.2.3'
        }
    });
    fs.writeFileSync(
        path.join(backend, 'src', 'index.js'),
        "import express from 'express';\nconst app = express();\napp.use(express.json());\napp.listen(4010);\n"
    );
    return { frontend, backend };
}

function run(cwd, command, args) {
    return spawnSync(command, args, {
        cwd,
        encoding: 'utf8',
        windowsHide: true,
        shell: process.platform === 'win32'
    });
}

test('live MariaDB migrations and booking module load from an isolated client install', async (t) => {
    if (!process.env.TEST_MYSQL_HOST && !fs.existsSync('C:\\xampp\\mysql\\bin\\mysql.exe')) {
        t.skip('MariaDB/MySQL is not available');
        return;
    }

    const project = fs.mkdtempSync(path.join(os.tmpdir(), 'aibit-ub-live-'));
    const { frontend, backend } = createClient(project);

    const frontendInstall = run(frontend, process.platform === 'win32' ? 'npm.cmd' : 'npm', [
        'install', '--no-fund', '--no-audit'
    ]);
    assert.equal(frontendInstall.status, 0, frontendInstall.stderr || frontendInstall.stdout);

    const backendInstall = run(backend, process.platform === 'win32' ? 'npm.cmd' : 'npm', [
        'install', '--no-fund', '--no-audit'
    ]);
    assert.equal(backendInstall.status, 0, backendInstall.stderr || backendInstall.stdout);

    const setup = spawnSync(
        process.execPath,
        [
            CLI,
            'setup',
            'universal-booking',
            '--apply',
            '--preset',
            'salon-spa',
            '--accept-feature-defaults',
            '--registry-dir',
            REGISTRY_DIR
        ],
        { cwd: project, encoding: 'utf8', windowsHide: true }
    );
    assert.equal(setup.status, 0, setup.stderr || setup.stdout);

    fs.writeFileSync(
        path.join(backend, '.env'),
        [
            'MYSQL_HOST=127.0.0.1',
            'MYSQL_PORT=3306',
            'MYSQL_USER=root',
            'MYSQL_PASSWORD=',
            `MYSQL_DATABASE=${DATABASE}`,
            'BOOKING_TABLE_PREFIX=ubt_',
            'BOOKING_PRESET_KEY=salon-spa',
            ''
        ].join('\n')
    );

    const migrate = spawnSync(
        process.execPath,
        [
            CLI,
            'migrate',
            'universal-booking',
            '--apply',
            '--table-prefix',
            'ubt_',
            '--registry-dir',
            REGISTRY_DIR
        ],
        {
            cwd: project,
            encoding: 'utf8',
            windowsHide: true,
            env: {
                ...process.env,
                MYSQL_HOST: '127.0.0.1',
                MYSQL_USER: 'root',
                MYSQL_PASSWORD: '',
                MYSQL_DATABASE: DATABASE
            }
        }
    );
    assert.equal(
        migrate.status,
        0,
        `${migrate.stdout || ''}\n${migrate.stderr || ''}`
    );

    const mysql = require(path.join(backend, 'node_modules', 'mysql2', 'promise'));
    const connection = await mysql.createConnection({
        host: '127.0.0.1',
        user: 'root',
        password: '',
        database: DATABASE
    });
    try {
        const [tables] = await connection.query("SHOW TABLES LIKE 'ubt_%'");
        assert.ok(tables.length > 0, 'Expected prefixed booking tables');
        const [migrations] = await connection.query(
            "SHOW TABLES LIKE 'aibit_schema_migrations'"
        );
        assert.equal(migrations.length, 1);
        const [applied] = await connection.query(
            'SELECT migration_id FROM aibit_schema_migrations ORDER BY migration_id'
        );
        const appliedIds = applied.map(row => row.migration_id);
        assert.equal(appliedIds.includes('019_policy_fields_reviews_favorites_and_events'), true);
        assert.equal(appliedIds.includes('020_staff_eligibility_themes_presets_and_recipes'), true);
        const [versionRows] = await connection.query('SELECT VERSION() AS version');
        assert.match(String(versionRows[0].version), /MariaDB/i);
    } finally {
        await connection.end();
    }

    const installedFeatures = JSON.parse(
        fs.readFileSync(
            path.join(frontend, 'aibit-integration', 'universal-booking', 'installation.json'),
            'utf8'
        )
    ).features;

    const bookingScript = path.join(backend, 'live-booking-check.mjs');
    fs.writeFileSync(
        bookingScript,
        `
import mysql from 'mysql2/promise';
import { createMysqlRepositories } from './modules/universal-booking/repositories/index.js';
import { createBookingModule } from './modules/universal-booking/index.js';

const pool = mysql.createPool({
  host: process.env.MYSQL_HOST,
  port: Number(process.env.MYSQL_PORT || 3306),
  user: process.env.MYSQL_USER,
  password: process.env.MYSQL_PASSWORD || '',
  database: process.env.MYSQL_DATABASE,
  timezone: 'Z'
});

const tablePrefix = process.env.BOOKING_TABLE_PREFIX || 'ubt_';
const repos = createMysqlRepositories({ pool, tablePrefix });
const hours = [0, 1, 2, 3, 4, 5, 6].map((dow) => ({
  day_of_week: dow,
  open_time: '08:00:00',
  close_time: '20:00:00',
  is_closed: false,
  is_overnight: false
}));
const policyId = await repos.core.savePolicy('default', {
  name: 'Live Test Policy',
  auto_confirm: true,
  min_notice_minutes: 0,
  max_advance_days: 90,
  slot_interval_minutes: 15,
  is_default: true
});
const branchId = await repos.branch.saveBranch('default', {
  code: 'LIVE' + Date.now().toString().slice(-6),
  name: 'Live Test Branch',
  timezone: 'UTC',
  currency: 'USD',
  is_default: true,
  is_active: true,
  operatingHours: hours
});
const unique = Date.now().toString().slice(-6);
const categoryId = await repos.catalog.saveCategory('default', {
  slug: 'live-consult-' + unique,
  name: 'Live Consultations',
  sort_order: 1
});
const serviceId = await repos.catalog.saveService('default', {
  category_id: categoryId,
  code: 'LIVE-CONSULT-' + unique,
  name: 'Live Consultation',
  booking_mode: 'staff',
  delivery_type: 'physical',
  pricing_type: 'fixed',
  price_minor: 5000,
  currency: 'USD',
  duration_minutes: 30,
  requires_staff: true,
  requires_resource: false,
  policy_id: policyId
});
const staffId = await repos.staff.saveStaff('default', {
  display_name: 'Live Specialist',
  branchIds: [branchId],
  services: [{ service_id: serviceId }],
  shifts: [0, 1, 2, 3, 4, 5, 6].map((dow) => ({
    branch_id: branchId,
    day_of_week: dow,
    start_time: '08:00:00',
    end_time: '20:00:00'
  }))
});
const mod = createBookingModule({
  pool,
  tablePrefix,
  presetKey: 'salon-spa',
  features: ${JSON.stringify(installedFeatures)},
  guestTokenSecret: 'live-test-guest-secret'
});
const date = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
const slots = await mod.services.availabilityService.getAvailableSlots('default', {
  branchId,
  serviceId,
  date,
  staffId
});
if (!slots.length) {
  throw new Error('No live availability slots were returned');
}
const created = await mod.services.bookingService.createBooking(
  'default',
  {
    branchId,
    serviceId,
    staffId,
    startAt: slots[0].startAt,
    customer: {
      firstName: 'Live',
      lastName: 'Tester',
      consentAccepted: true,
      email: 'live.tester@example.invalid'
    }
  },
  { actorRole: 'customer', customerId: 'cust_live_01' }
);
if (!created?.booking?.reference_code) {
  throw new Error('Live booking creation did not return a reference code');
}
console.log(created.booking.reference_code);
await pool.end();
`
    );

    const booking = spawnSync(
        process.execPath,
        [bookingScript],
        {
            cwd: backend,
            encoding: 'utf8',
            windowsHide: true,
            env: {
                ...process.env,
                MYSQL_HOST: '127.0.0.1',
                MYSQL_PORT: '3306',
                MYSQL_USER: 'root',
                MYSQL_PASSWORD: '',
                MYSQL_DATABASE: DATABASE,
                BOOKING_TABLE_PREFIX: 'ubt_'
            }
        }
    );
    assert.equal(booking.status, 0, `${booking.stdout || ''}\n${booking.stderr || ''}`);
    assert.match(booking.stdout, /BK-/);

    const customized = path.join(frontend, 'booking.config.json');
    fs.writeFileSync(
        customized,
        JSON.stringify({ preset: 'salon-spa', customized: true }, null, 2)
    );

    const repair = spawnSync(
        process.execPath,
        [
            CLI,
            'repair',
            'universal-booking',
            '--apply',
            '--registry-dir',
            REGISTRY_DIR
        ],
        { cwd: project, encoding: 'utf8', windowsHide: true }
    );
    assert.equal(repair.status, 0, repair.stderr || repair.stdout);
    const repaired = JSON.parse(fs.readFileSync(customized, 'utf8'));
    assert.equal(repaired.customized, true);

    const record = JSON.parse(
        fs.readFileSync(
            path.join(frontend, 'aibit-integration', 'universal-booking', 'installation.json'),
            'utf8'
        )
    );
    assert.equal(record.preset, 'salon-spa');
});
