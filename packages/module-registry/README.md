# @aqsatahir650/practice-module-registry

Versioned source registry for the AiBit hybrid module system.

## Contents

- Advanced Authentication module `auth-advanced`
- Salon complete business solution `salon`
- Universal Booking reusable module `universal-booking`
- Legacy booking placeholder remains development-only and is excluded from distributable builds
- Legacy Basic Authentication `auth` is no longer distributed

Each module includes:

- Module manifest
- Editable frontend and backend source
- Database migrations
- Integration templates
- SHA-256 file inventory

## Development

```bash
npm run registry:validate
npm run registry:build
```

Canonical sources live in the repository `registry/` directory.
Generated package contents are written to `packages/module-registry/registry`.

## License

MIT
