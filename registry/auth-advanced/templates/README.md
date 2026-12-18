# Advanced Authentication (auth-advanced)

Portable, configuration-driven authentication imported from `universal-auth` v1.1.0.

- Backend: `modules/auth-advanced` (Express + MySQL, ESM)
- Frontend: `src/modules/auth-advanced` (React / Next.js App Router)
- Admin (optional): `src/modules/auth-admin`
- Migrations: `migrations/*.sql` (use the `{{PREFIX}}` table prefix token)

## Important

- `auth-advanced` is incompatible with the simple `auth` module. Install only one of them.
- Next.js is supported. Vite is not.
- The full backend is always installed. Features are switched at runtime through
  `createAuthModule({ config: { features } })`; only UI components that are
  safely excludable are removed from the frontend/admin trees.
- At least one of `email-login`, `username-login`, or `phone-login` must stay enabled.
- Migrations are never applied automatically. Review and run them yourself,
  replacing `{{PREFIX}}` with your table prefix (default `auth_`).

## Required secrets

`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `OTP_HMAC_SECRET`, and `ENCRYPTION_KEY`
(64 hex characters) are generated for you. Google, GitHub, and SMTP credentials are
optional; the related features stay enabled but degrade gracefully until configured.

## Next steps

1. `templates/backend-integration.txt`
2. `templates/frontend-integration.txt`
3. `templates/admin-integration.txt` (only when the admin panel is installed)

Reference documentation lives in `docs/` (`FEATURE_INVENTORY.md`, `AIBIT_ADAPTATION.md`).
