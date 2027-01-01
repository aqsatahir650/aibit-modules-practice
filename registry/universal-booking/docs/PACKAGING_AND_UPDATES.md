# Packaging, Selective Installation, and Update Compatibility

This document records the recommended future central AiBit packaging strategy for the standalone Universal Booking module. It does not change the central AiBit CLI or registry.

## 1. Canonical Module Boundary

Keep **one** universal booking module. Do not create a separate complete package for each of the 16 industry presets.

Recommended future package units:

| Package | Contents | Why |
|---------|----------|-----|
| `@aibit/universal-booking-server` | Express module, repositories, services, migrations, seeders, provider interfaces | Shared booking engine used by every preset |
| `@aibit/universal-booking-client` | Customer booking, customer portal, adapters | Reusable customer UI |
| `@aibit/universal-booking-admin` | Admin console components | Optional `booking-admin` surface |
| `@aibit/universal-booking-staff` | Staff portal | Optional `staff-portal` surface |
| `@aibit/universal-booking` | Manifest, ownership metadata, docs, standalone Next.js host | Install/update/repair orchestration |

Preset definitions stay inside the shared engine (`config/presets.js`, `config/industryCatalogs.js`). Industry installs select `presetKey`; they must not ship 16 duplicated engines.

## 2. Physical vs Runtime Feature Selection

Use `feature-ownership.json` as the source of truth.

Physical installation and runtime activation are different:

- **Fresh selective installation** physically omits files owned only by disabled `physical-exclusion` features when that omission is declared safe.
- **Enabling** a previously omitted optional feature copies its required files, dependencies, and additive migrations.
- **Disabling** a previously installed feature records the feature as off, hides its UI, and returns HTTP `403 FEATURE_DISABLED`. Disable does **not** delete existing source files, customized files, applied migrations, or booking data.
- **Re-enabling** restores functionality. If files were omitted on a fresh install, enable copies them again. If files remained after a later disable, enable reactivates the existing files.
- **Runtime-only** features always stay installed. Disabling them changes flags and API enforcement only.
- **Update and repair** respect the recorded feature selection. They restore missing managed files for enabled features and do not silently re-enable disabled features.

Never claim physical exclusion when disable only hides a screen or blocks an endpoint. Never delete shared engine files required by another enabled feature. Historical bookings, payments, and previously applied migrations stay intact.

Recommended install flow for a future CLI:

1. Read `module.manifest.json` and `feature-ownership.json`.
2. Resolve the selected preset and feature set, including prerequisites.
3. Copy `sharedCore` plus files owned by enabled features.
4. Physically omit only `physicallyExcludedFiles`.
5. Apply additive migrations; never drop tables on update or disable.
6. Persist selected preset, enabled features, and feature overrides in project lock state.
7. Hide development-only preset switching in production industry installs. Super Admin preset tools remain available only when `industry-presets` is enabled for the host.

## 3. Install, Update, and Repair

- **Install**: copy managed source, write environment, run `scripts/migrate.js`, optionally seed, then start the host.
- **Update**: add new migrations only. Do not rewrite previously released `001`–`020` files. Preserve bookings, ledger rows, theme versions, and feature selections.
- **Repair**: restore missing managed files from the package, re-apply pending migrations, and leave customized tenant data intact.
- Table prefix isolation remains `BOOKING_TABLE_PREFIX`.
- Demo authentication (`x-dev-auth-role`) is development-only and must stay disabled in production.

## 4. Central AiBit Capabilities Still Required

The current central CLI is not modified by this module. Future registry/CLI support should:

- Read hybrid ownership metadata.
- Solve the feature graph, including conflicts and prerequisites.
- Copy files selectively without duplicating the engine per preset.
- Persist lock state across updates.
- Install optional `stripe` / `nodemailer` only when the matching feature and provider are selected.
- Inject host authentication instead of the standalone demo fixture.
