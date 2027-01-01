# Hybrid Selective Installation Contract

This document defines the metadata and lifecycle contract for installing, enabling, and disabling features in `@aibit/universal-booking` without duplicating the engine or modifying central AiBit inside this repository.

## 1. Installation Modes

Every feature in `module.manifest.json` and `feature-ownership.json` declares one of three `installationMode` values:

- **`shared-core`** (2 features): `appointment-booking`, `service-management`. Always installed; cannot be disabled.
- **`physical-exclusion`** (12 features): Independently owned files can be physically omitted on a fresh install without breaking imports, exports, or startup:
  - `recurring-bookings`
  - `group-bookings`
  - `package-booking`
  - `waiting-list`
  - `payment-integration` (optional Stripe/test adapters; noop interface stays in shared core)
  - `booking-reminders` (outbox service, reminder worker `backend/jobs/reminderWorker.js`, SMTP/test adapters; noop interface stays in shared core)
  - `google-calendar` (calendar sync service & Google adapter)
  - `staff-portal` (`client/src/modules/booking-staff/*` & `staffPortalController.js`)
  - `booking-admin` (`client/src/modules/booking-admin/*` & `adminController.js`)
  - `booking-reports` (`reportService.js`, `dashboardService.js`, `utils/csv.js`)
  - `realtime-updates` (`realtimeEventBus.js`)
  - `integration-events` (`integrationEventService.js`)
- **`runtime-only`** (21 features): Coupled to shared core controllers, services, repositories, or host barrel exports (`client/src/modules/booking/index.js`). Files stay installed; runtime feature flags and backend `requireFeature(...)` middleware enforce HTTP `403 FEATURE_DISABLED` when disabled.

## 2. How Physical Exclusion Works Safely

- `server/src/modules/booking/optionalLoaders.js` loads optional backend modules once at startup via top-level `await` with `fs.existsSync(...)` checks. `createBookingModule(options)` stays **100% synchronous** and backward-compatible.
- `server/src/modules/booking/routes/createBookingRouter.js` omits `/staff-portal/*` and `/admin/*` route blocks when `staffPortalController` or `adminController` is absent.
- `featureControllers.js` and `adminController.js` return HTTP `403 FEATURE_DISABLED` when an optional service (`recurringService`, `groupService`, `packageService`, `waitlistService`, `calendarSyncService`, `reportService`, `dashboardService`) is absent.
- `reminderWorker.js` always expires stale core slot holds (`appointment-booking`) and skips notification outbox / integration event dispatch when disabled per tenant.

## 3. Dependency Resolver

Use `server/src/modules/booking/utils/featureResolver.js`:

- `resolveInstallationPlan({ manifest, ownership, presetKey, selectedFeatures, disabledFeatures, featureOverrides, autoIncludePrerequisites })`
  - Computes the exact union of backend, customer frontend, admin frontend, staff portal, shared core, script, migration, npm dependency, environment variable, route, and permission entries.
  - Enforces required features, transitive prerequisites, and declared conflicts.
  - Returns `files.physicallyExcludedFiles` (only files exclusively owned by disabled `physical-exclusion` features) and `files.retainedSharedFromDisabled` (shared or `runtime-only` files kept intact).
- `diffInstallationPlans(currentPlan, targetPlan, { customizedFiles })`
  - Computes files/dependencies/env vars/migrations to add when enabling a previously excluded feature.
  - Preserves customized files (`filesPreservedOnDisable`).
  - Always returns `migrationsToDrop: []` so applied migrations and historical records are never destroyed.

## 4. Central AiBit CLI lifecycle

The central CLI already installs, enables, disables, updates, and repairs Universal Booking from this metadata.

Physical installation versus runtime activation:

1. A **fresh selective install** copies shared core plus enabled-feature files and physically omits independently owned files for disabled `physical-exclusion` features.
2. **Enable** installs any missing files, dependencies, and additive migrations required by that feature.
3. **Disable** persists the disabled flag and turns functionality off. It does not destructively remove existing source files, customized files, applied migrations, or stored booking records.
4. **Re-enable** restores functionality, copying files again only when they are missing.
5. **Update and repair** honor the recorded feature selection.

These manifest fields remain the source of truth for that lifecycle:

1. **Ownership Metadata Reader**: Read `hybridInstallation.ownershipMetadata` (`feature-ownership.json`) alongside `module.manifest.json`.
2. **Transitive Feature Graph Solver**: Validate `required`, `prerequisites`, `conflicts`, and preset overrides before copying files.
3. **Selective File Copy Engine**: Exclude `files.physicallyExcludedFiles` on fresh installs while always copying `sharedCore` and `retainedSharedFromDisabled`.
4. **Non-Destructive Feature Toggle Commands**:
   - *Enable feature*: copy `filesToAdd`, install `npmDependenciesToAdd`, prompt for new `envVarsToAdd`, and run `migrationsToApply`.
   - *Disable feature*: persist disabled state in tenant/app configuration, preserve installed source files, customized files, database tables, and historical bookings/entitlements.
5. **Lock/State Persistence**: Persist `presetKey`, `enabledFeatures`, `disabledFeatures`, and `featureOverrides` in project lock state so updates/repairs never silently re-enable explicitly disabled features.
6. **Optional Dependency Resolution**: Install `npmDependencies.optional` (`stripe`, `nodemailer`) only when the owning feature is enabled and the corresponding external provider is selected.

## 5. Required Local Validation Tasks

Local MariaDB 10.4 can apply the additive migrations used by this module, but the supported production target remains MySQL 8+ InnoDB. Distinguish those engines in validation reports.

Local validation currently includes MariaDB 10.4 migration/lock tests and a standalone Next.js production build. Before publishing, also complete:

- **MySQL 8+ InnoDB Integration**: Re-run `node --test tests/mysql.integration.test.js` against MySQL 8+; MariaDB 10.4 is not a substitute for the supported production target.
- **External Provider Smoke Tests**: Validate live Stripe webhook signatures (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`), SMTP delivery (`BOOKING_SMTP_*` / `SMTP_*`), and Google Calendar OAuth push sync (`GOOGLE_*`) when those optional adapters are enabled.
