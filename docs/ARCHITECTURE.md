# AiBit central project architecture

This repository is the source of truth for the AiBit hybrid module system.
Canonical module sources live in `registry/`. The distributable registry
package is generated into `packages/module-registry/registry` by
`npm run registry:build`.

## Folder structure

| Path | Responsibility |
| --- | --- |
| `registry/` | Canonical module sources and `registry.json` |
| `packages/module-registry/` | Versioned registry package |
| `packages/module-cli/` | Install, integrate, update, repair, migrate, feature lifecycle |
| `packages/core-node/` | Shared backend primitives (sessions, rate limit, security) |
| `packages/core-react/` | Shared React provider/runtime used by hybrid modules |
| `packages/booking-node/` | Booking backend package (future Booking module) |
| `packages/booking-react/` | Booking frontend package (future Booking module) |
| `tests/` | Registry, CLI, and auth-advanced validation |
| `scripts/` | Registry build, release status, compatibility helpers |
| `releases/` | Locally prepared unpublished tarballs |

Do not treat `packages/module-registry/registry/` as editable source.
Rebuild it from `registry/`.

## Shared versus module-specific code

Shared:

- Project detection and framework classification
- Dependency resolution and synchronization
- Source install, merge, update conflict handling, backups
- Feature enable/disable engine
- Registry caching and release pin validation
- Generic Express/Next/Vite helper functions in the CLI adapters

Module-specific:

- `registry/auth-advanced/**` Advanced Authentication implementation
- `packages/module-cli/src/adapters/*-auth-advanced.js`
- Booking manifests, templates, and `booking-*` packages

Legacy Basic Authentication (`auth`) is no longer distributed. Client
projects that still have `auth` installed are detected and reported.
The current CLI does not convert those projects to `auth-advanced`.

## Adding a new module

1. Add canonical sources under `registry/<module>/` with `module.json`.
2. Register the module in `registry/registry.json`. Use `development`
   until it is ready; unfinished modules are excluded from the built package.
3. Add CLI integration only if the generic engine cannot express it.
4. Keep shared helpers generic. Do not put Booking or Payments logic in
   authentication adapters.
5. Add focused tests, then run `npm run registry:validate` and
   `npm run registry:build`.

## Adding or changing a feature

1. Update the module `module.json` feature definition: files, migrations,
   dependencies, environment, and integration metadata.
2. Keep required security features non-configurable.
3. Use the generic commands:
   - `aibit feature enable <module> <feature> --apply`
   - `aibit feature disable <module> <feature> --apply`
4. Rebuild the registry and run the module's focused tests.

## Focused tests

```bash
npm run registry:build
node --test tests/installation/legacy-auth-compat.test.cjs
npm run test:auth-advanced
npm run test:hybrid
```

## Releases

1. Bump only the packages that changed.
2. Keep the CLI `REGISTRY_VERSION` pin identical to the registry package
   version.
3. `npm run release:validate-pin`
4. `npm run release:prepare`
5. `npm run release:status`
6. Publish registry first, then CLI. Do not publish from an agent session
   unless explicitly requested.

Removing the previously distributed `auth` module is a breaking catalog
change. Use a major version for the registry and CLI.
