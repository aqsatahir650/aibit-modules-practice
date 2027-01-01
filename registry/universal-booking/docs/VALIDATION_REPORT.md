# Validation Report

## Executed Checks (Passed)

1. **Automated Unit, HTTP, Concurrency, Preset, RBAC, Branch Config & Provider Suite (`npm test`)**
   - **Result**: `123` passed, `0` failed, `0` skipped.
   - Includes `tests/branchConfig.test.js` (HQ defaults, branch overrides, locks, reset, theme inheritance, branch tax quotes) and `tests/presetBookings.test.js` (booking creation, availability, and pricing across all 16 industry presets).
   - Preserved prior coverage for hotel reservations, restaurant availability on all branches, rental daily pricing, branch authorization, cross-preset isolation, availability blocks, concurrency, and admin request handling.

2. **Manifest and Feature Ownership Integrity**
   - `module.manifest.json` and `feature-ownership.json` remain schema `1.1`, module version `1.0.0`, with 35 feature IDs matching `BOOKING_FEATURES`.
   - Hybrid installation test confirms referenced source files exist.
   - Shared-core migration `021_branch_config_overrides.sql` is declared in both metadata files.

3. **Live MariaDB 10.4.32 Integration**
   - `mysql.integration.test.js` ran against local MariaDB 10.4.32 (XAMPP), not MySQL 8+.
   - Live schema has migrations `001`–`021` and table `booking_branch_settings`.
   - Isolated test prefix migrations, idempotent re-run, seed, and concurrent `FOR UPDATE` booking race passed on that MariaDB instance.

4. **Next.js App Router Production Build (`npm run build`)**
   - Standalone client production compilation completed for `/`, `/admin`, `/bookings`, and `/staff`.

5. **Browser Workflow Checks (`http://localhost:3000`)**
   - Super Admin, Branch Admin 1, and Branch Admin 2 admin settings/themes/permissions were previously verified.
   - Customer wizard loaded effective Midtown profile, stayed mounted across branch switches, and fell back to HQ profile on Westside.
   - Customer My Bookings portal rendered.
   - Staff portal required `booking:staff` and loaded assigned upcoming work for the Staff fixture.

## Environment Notes

- Supported production database target remains **MySQL 8+ InnoDB**. Local execution used **MariaDB 10.4.32**.
- Live Stripe, SMTP, Google Calendar, and geocoding providers were not exercised; adapters report unconfigured when credentials are absent.
- Demo authentication (`x-dev-auth-role`) is development-only.
