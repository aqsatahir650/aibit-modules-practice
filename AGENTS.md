# Agent entry points

Use these paths instead of exploring the whole repository.

## Primary authentication

- Canonical source: `registry/auth-advanced/`
- Manifest: `registry/auth-advanced/module.json`
- Feature inventory: `registry/auth-advanced/docs/FEATURE_INVENTORY.md`
- Adaptation notes: `registry/auth-advanced/docs/AIBIT_ADAPTATION.md`
- Focused tests: `npm run test:auth-advanced`

Preserve auth-advanced 1.2.4 navigation: no auto-login after registration;
after registration / email verification / logout / password reset go to
`/login`; after login go to `/profile`.

## CLI and registry

- CLI: `packages/module-cli/`
- Canonical registry: `registry/registry.json`
- Build: `npm run registry:build`
- Pin check: `npm run release:validate-pin`

## Salon complete business solution

- Canonical application source: `packages/salon-web/`, `packages/salon-admin/`, `packages/salon-server/`
- Registry metadata: `registry/salon/`
- Import allowlisted source: `node scripts/import-salon.cjs`
- Focused tests: `npm run test:salon`
- Do not modify `E:\Documents\glamappoint-latest`
- Do not add inventory or service recipe functionality

## Universal Booking

- Canonical source: `registry/universal-booking/`
- Manifest: `registry/universal-booking/module.json`
- Feature ownership: `registry/universal-booking/feature-ownership.json`
- Import: `node scripts/import-universal-booking.cjs --apply`
- Focused tests: `npm run test:universal-booking`
- Keep the original standalone project at
  `E:\Documents\aibit-universal-booking` unchanged.

## Legacy booking placeholder

- Booking source packages: `packages/booking-node/`, `packages/booking-react/`
- Booking registry placeholder: `registry/booking/`
- Booking CLI templates: `packages/module-cli/templates/booking/`
- Do not treat the development `booking` placeholder as `universal-booking`.
- Keep shared infrastructure reusable for Payments, Notifications, and
  Staff Management.

## Legacy Basic Authentication

`auth` is discontinued. If a client still has it installed, detect it and
tell the operator to use historical CLI/registry `2.2.8`. Do not convert
databases or treat `auth` as `auth-advanced`.

## Do not edit

- `Vite-React-Frontend/`
- `Node-Backend/`
- Client MySQL databases
- Generated `packages/module-registry/registry/` except by rebuilding
