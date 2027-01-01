# @aqsatahir650/practice-module-cli

Common AiBit CLI for installing and maintaining hybrid modules.

## Interactive manager

From a compatible React/Vite + Express/MySQL client project root:

```bash
npx --yes --package=@aqsatahir650/practice-module-cli@2.0.2 aibit
```

In an interactive terminal this detects the project, lists registry modules,
supports searchable selection, optional feature selection, shows the install
plan, asks for one confirmation, then installs and integrates.

Non-interactive/CI environments print help and require explicit commands.

## Common commands

```bash
aibit list
aibit doctor
aibit installed
aibit init

# Preview a single-module install
aibit setup auth-advanced

# Apply a single-module install
aibit setup auth-advanced --apply

# Preview or install the salon complete business solution
aibit setup salon
aibit setup salon --apply --accept-feature-defaults
aibit setup salon --apply --targets web,server --features "salon.reviews=false"
aibit migrate salon
aibit migrate salon --apply
aibit feature disable salon reviews --apply
aibit update salon --apply
aibit repair salon --apply

# Preview or install Universal Booking into an existing client
aibit setup universal-booking --preset salon-spa
aibit setup universal-booking --apply --preset salon-spa --accept-feature-defaults
aibit setup universal-booking --apply --preset hotel-accommodation --features "payment-integration=false,staff-portal=false"
aibit setup universal-booking --apply --preset salon-spa --backend-url https://api.example.com/api/v1/booking
aibit migrate universal-booking --apply --table-prefix booking_
aibit feature list universal-booking
aibit feature enable universal-booking waiting-list --apply
aibit feature disable universal-booking guest-booking --apply
aibit update universal-booking --apply
aibit repair universal-booking --apply

# Apply multiple modules in one planned batch
aibit setup auth-advanced universal-booking --apply --preset salon-spa

# Approve a specific dependency resolution plan (CI / non-interactive)
aibit setup auth-advanced --apply --approve-deps=<plan-id>

# Approve the printed dependency resolution plan
aibit setup auth-advanced --apply --approve-deps

# Show verbose npm conflict details when resolution fails
aibit setup auth-advanced --apply --verbose

# Repair application wiring for an already installed module
aibit integrate auth-advanced
aibit integrate auth-advanced --apply

aibit diff auth-advanced
aibit outdated
aibit update auth-advanced --dry-run
aibit update auth-advanced --apply
aibit rollback auth-advanced
aibit migrate auth-advanced
aibit migrate auth-advanced --apply

# List features for a module or complete business solution
aibit feature list auth-advanced
aibit feature list salon

# Enable or disable an optional feature
aibit feature enable auth-advanced captcha --apply
aibit feature disable auth-advanced captcha
aibit feature disable auth-advanced captcha --apply
```

## Feature selection

Feature metadata comes from each module manifest. The common CLI never hardcodes
module-specific feature prompts; optional features are discovered from registry
metadata for every selected module.

- Required security capabilities are always enabled and cannot be deselected.
- Optional features are shown when implemented and configurable.
- Interactive `aibit` prompts for modules and optional features.
- Interactive `aibit setup <module> --apply` skips module selection but still
  prompts for optional features unless choices were supplied explicitly.
- Non-interactive/CI sessions never hang waiting for feature prompts.

```bash
# Explicit feature choices (single module)
aibit setup auth --apply --features signup=false

# Explicit feature choices (multi-module)
aibit setup auth inventory --apply --features auth:signup=false,inventory:foo=true

# Accept registry defaults without prompting
aibit setup auth --apply --accept-feature-defaults
```

PowerShell: quote the feature spec so commas are not treated as argument
separators, and call the `aibit` executable (or `npx aibit`):

```powershell
aibit setup auth-advanced --apply --accept-feature-defaults `
  --features "login=true,email-login=true,signup=false,phone-login=false"

# Minimal login-only: set every optional feature you do not want to false.
# Unspecified optional features keep registry defaults (often true).
```

- For authentication, disabling `signup` prevents `/register` page generation,
  hides registration navigation, and disables the public signup API mount.
- Selected features are stored in the module installation record and
  `aibit-lock.json`. Integration repair and updates preserve prior selections.
- List recorded selections separately from verified runtime state with
  `aibit feature list <product-id>`.
- Disable an optional feature later with
  `aibit feature disable <module> <feature>` (dry-run) or `--apply`.
  Required features cannot be disabled. Disabled selections stay disabled
  during updates, repairs, and unrelated feature activations. Re-enable with
  `aibit feature enable <module> <feature> --apply`.

## Registry options

```bash
--registry-dir <directory>
--registry-file <archive.tgz>
--registry-version <x.y.z>
--preview
```

Default registry package version: `3.2.0`.

CAPTCHA-enabled auth-advanced installs prompt for Cloudflare Turnstile, Google
reCAPTCHA, or the development-only test provider. Non-interactive installs can
pass `--captcha-provider turnstile|recaptcha|test`. Test CAPTCHA is refused
outside local development and testing. CAPTCHA-disabled installs need no
CAPTCHA credentials.

Authenticated profile pages include a reusable LogoutButton. Normal logout
stays available even when optional features such as profile management or
logout-all-devices are disabled.


Only `ready` modules are installable by default. Preview modules require
`--preview` or an explicit interactive opt-in. Development/unavailable modules
are not installable.

## Supported client structures

Automatic frontend integration supports:

### Vite React (JavaScript and TypeScript)

- Apps without React Router (path-based `/login` and `/register`)
- Apps that already use React Router `Routes` / `Route`
- Standard `main.jsx` / `main.tsx` including `StrictMode` and trailing commas
- Default Vite configs with or without an existing `server` section

### Next.js (JavaScript and TypeScript)

- App Router (`app/` or `src/app/`)
- Pages Router (`pages/` or `src/pages/`)
- Client provider wrapper for Server Component layouts
- Generated login/register pages using the installed auth components
- `next.config.*` rewrite for same-origin `/auth` API proxying

### Project layouts

Detection recognizes common layouts such as `client/` + `server/`,
`frontend/` + `backend/`, `apps/web` + `apps/api`, and root frontend with
`server/`. Interactive mode prompts when multiple candidates exist.

Automatic backend integration mounts authentication into an existing Express
entry (ESM or CommonJS). CommonJS servers use dynamic `import()` for the ESM
auth module. If no database handle exists, a mysql2 connection bootstrap is
added from environment variables.

## Backend port for the Vite proxy

The CLI detects the Express port from, in order:

1. `backend.port` in `aibit.json`
2. `PORT` / `SERVER_PORT` / `APP_PORT` in the backend `.env`
3. A numeric `app.listen(port)` (or common `process.env.PORT || port` forms)

Example:

```json
{
  "schemaVersion": 1,
  "frontend": { "directory": "frontend" },
  "backend": {
    "directory": "backend",
    "port": 4000
  }
}
```

If the port cannot be determined safely, integration is blocked with instructions
rather than hardcoding port 5000.

## Lifecycle notes

- Database migrations never run during ordinary module installation.
- Apply migrations explicitly with `aibit migrate <module> --apply`.
- Updates use three-way merging against the installed baseline.
- Rollback restores source, baselines, and installation metadata.
- Rollback does not reverse database schema changes.
- Client customizations and CSS module styling are preserved.

## Dependency conflict resolution

Before writing module source, the CLI dry-runs `npm install --strict-peer-deps`
for the shared dependency set across selected modules.

Automatic without extra approval:

- Install missing required dependencies
- Reuse compatible installed dependencies
- Choose versions inside existing declared ranges
- Deduplicate shared requirements across modules

Requires explicit approval (`--approve-deps`, plan id, or interactive confirm):

- Downgrading a direct dependency
- Changing a declared version range
- Major upgrades outside the declared range
- Framework majors (React, Next.js, Express, and similar)

The CLI never uses `--force`, `--legacy-peer-deps`, or arbitrary npm overrides
to bypass peer conflicts. Dry-run commands do not modify manifests or lockfiles.

## Known limitations

- Application integration adapters are currently implemented for `auth`.
- The registry is retrieved as a versioned package; per-module remote source
  packages are a future extension path.
- npm install, file install, and database migrate are not one distributed
  transaction. Failures are reported accurately; partial npm restoration is
  limited to package manifest/lockfile backups.
- Dependency recovery restores package manifests and lockfiles; `node_modules`
  may still need a manual `npm install` after a failed install mid-flight.

## License

MIT
