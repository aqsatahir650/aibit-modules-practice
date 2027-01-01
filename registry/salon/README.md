# Salon complete business solution

GlamAppoint is registered as solution ID `salon`.

Canonical application source lives in:

- `packages/salon-web`
- `packages/salon-admin`
- `packages/salon-server`

Registry builds copy that source into `salon/apps/{web,admin,server}`.

Install with the AiBit CLI:

```bash
aibit setup salon --apply --accept-feature-defaults
```

Required features stay enabled. Optional features are configured at runtime
through the Fastify API. Shared source files are never removed.

Do not install `auth-advanced` or Universal Booking as mandatory salon
dependencies. GlamAppoint remains independently functional.
