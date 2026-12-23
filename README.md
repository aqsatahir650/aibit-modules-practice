# AiBit Modules

Central repository for the AiBit hybrid module installer, registry, and
reusable application modules.

Advanced Authentication (`auth-advanced`) is the supported authentication
module. The legacy Basic Authentication module (`auth`) is no longer
distributed.

## Quick start

```bash
npm install
npm run registry:validate
npm run registry:build
npm run test:auth-advanced
```

From a compatible client project:

```bash
npx --yes --package=@aqsatahir650/practice-module-cli aibit setup auth-advanced --apply
```

## Documentation

- Architecture: `docs/ARCHITECTURE.md`
- Agent entry points: `AGENTS.md`
- CLI: `packages/module-cli/README.md`
- Advanced Authentication: `registry/auth-advanced/docs/FEATURE_INVENTORY.md`

## Packages

- `@aqsatahir650/practice-module-cli`
- `@aqsatahir650/practice-module-registry`
- `@aqsatahir650/practice-core-node`
- `@aqsatahir650/practice-core-react`
- Booking packages remain available for the upcoming Booking module

Historical `practice-auth-node` and `practice-auth-react` packages are not
unpublished. They are no longer part of this repository's current release
train.
