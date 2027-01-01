# AiBit Module Registry Adaptation Guide

`universal-auth` ships with `universal-auth/module.manifest.json` and structured metadata inside `universal-auth/server/modules/auth/config/features.js` so AiBit can install selected targets into multi-application client workspaces cleanly.

Full per-feature ownership (files, env, migrations, routes, credentials) lives in [`FEATURE_INVENTORY.md`](./FEATURE_INVENTORY.md).

## 1. Three Logical Installation Targets

| Target Key | Source Root | Purpose |
| :--- | :--- | :--- |
| `customerFrontend` | `universal-auth/client/src/modules/auth` | Customer login, signup, OTP verification, password reset, MFA, passkeys, profile, and sessions. Runs standalone with no admin files present. |
| `adminFrontend` | `universal-auth/client/src/modules/auth-admin` | Independently installable, configurable admin components (Users, Roles, Permissions, Invitations, Verification, Audit Logs, Auth Settings) with independent theming and zero global CSS. |
| `backend` | `universal-auth/server/modules/auth` | Shared Node.js + Express domain services with separate `customerRouter`, `adminRouter`, unified `router`, and `createAdminAuthModule` factory + MySQL migrations. |

## 2. Consuming `module.manifest.json`

1. Select installation arrangement (`customer-and-shared-backend`, `split-customer-and-admin-shared-backend`, `unified-nextjs-app`, or `separate-admin-backend`).
2. Read `targets[targetKey]` for target-specific `dependencies`, `envVars`, `routes`, `exports`, `migrations`, and file lists.
3. Validate chosen feature flags via `validateFeatureConfiguration(...)` across all **42 feature definitions** in `features.js` (SMS/Twilio and `/verify-phone` removed; phone remains a registration/profile/`phone-login` field).
4. Only mount enabled admin features in `adminRouter` (and set `admin: { enabled: false }` when installing customer-only backend).

## 3. Feature-to-Migration Ownership Matrix

| Migration File | Tables Created | Governing Feature IDs |
| :--- | :--- | :--- |
| `001_core_auth.sql` | `users`, `user_profiles` | `login`, `signup`, `email-login`, `username-login`, `phone-login`, `profile-management`, `profile-avatar`, `admin-user-management`, `account-approval`, `account-suspension`, `account-deactivation`, `account-deletion` |
| `002_sessions_and_tokens.sql` | `auth_sessions`, `refresh_tokens`, `login_attempts` | `login`, `remember-me`, `session-management`, `device-management`, `logout-all-devices` |
| `003_verification_and_resets.sql` | `verification_challenges`, `password_reset_tokens` | `email-verification`, `email-otp`, `passwordless-login`, `magic-link-login`, `forgot-password`, `reset-password`, `change-email` *(SMS/`verify-phone` removed; phone field + `phone-login` retained; `phone_verified_at` column remains for admin metadata only)* |
| `004_social_oauth.sql` | `social_accounts` | `google-login`, `github-login` |
| `005_mfa_and_passkeys.sql` | `mfa_methods`, `recovery_codes`, `passkey_credentials` | `two-factor-authentication`, `recovery-codes`, `passkeys` |
| `006_rbac_and_permissions.sql` | `roles`, `permissions`, `role_permissions`, `user_roles`, `user_permissions` | `role-management`, `permission-management`, `admin-user-management` |
| `007_invitations_consents_audit.sql` | `invitations`, `user_consents`, `security_audit_logs` | `invitation-registration`, `terms-consent`, `privacy-consent`, `marketing-consent`, `security-audit-logs` |
| `008_multi_tenancy.sql` | `organizations`, `organization_memberships`, `tenant_roles`, `tenant_role_assignments` | `multi-tenancy` |
| `009_admin_settings.sql` | `auth_settings` | `admin-auth-settings` |
| `010_password_reset_authorization.sql` | `password_reset_tokens.challenge_id`, `password_reset_tokens.purpose` | `forgot-password`, `reset-password` |

Password recovery screens keep the first Next.js render deterministic. OTP cooldown, authorization expiry, and sessionStorage reads run after mount so prerendering and Cache Components can complete without `Date.now()` during render.

**Do not rewrite previously applied migration files.** Add forward migrations if schema changes are required later.

## 4. Selective Installation Readiness

### What works today (runtime deselection)

- Feature flags passed into `createAuthModule({ config: { features } })` gate routes and UI. AiBit embeds the **full** true/false map for all 42 features — do not rely on a partial set of `FEATURE_*` environment variables.
- OAuth/email/captcha can stay feature-enabled without credentials (soft warnings; disabled social buttons).
- Admin router can be omitted (`admin.enabled=false`). Customer frontend installs without admin sources.

### Documented limitation: separate admin frontend app

AiBit installs optional `auth-admin` components into the **same** Next.js customer app when admin features are selected. A fully separate admin SPA/host (independent origin, routing, and build) is **not** generated yet — treat that as a client-side hosting concern until a dedicated admin app adapter ships.

### What blocks true file-level exclusion today

| Blocker | Impact | Recommended AiBit CLI adaptation |
| :--- | :--- | :--- |
| Monolithic services (`AuthService`, `VerificationService`, `PasswordService`, shared routers) | Cannot delete half a service when one nested feature is off | Treat backend as **always-full domain package**; use flags for exclusion, or invest in codegen/splitters later |
| Shared UI shell (`AuthProvider`, CSS modules, `fields.js`, `ConfigController`) | Customer install always needs these | Install customer shell + only copy feature-owned form/page files when feasible |
| Migration coupling | `001`+`002` always required; `003`–`009` are feature-owned but tables may still exist from prior installs | CLI should compute migration union from selected features; never drop tables silently |
| Provider modules under `providers/` | OAuth/email/captcha code ships even if unused | Optional CLI strip of unused provider directories when no selected feature lists that provider |
| App Router pages under `client/src/app/*` | Demo host includes pages for many features | Registry installs should generate pages only for selected UI routes from inventory |

### Safe exclusion tiers for the CLI

1. **Always install**: `login` + at least one of `email-login` / `username-login` / `phone-login` + migrations `001`,`002` + JWT/session stack.
2. **Target-level omit**: entire `adminFrontend` / admin router when admin features deselected.
3. **Feature-owned omit (frontend pages/components)**: use `ownedFrontendFiles` / `ownedAdminFrontendFiles` / UI routes from inventory when no other enabled feature shares them.
4. **Do not omit yet (without splitter)**: shared backend service files listed in multiple features.

## 5. Required AiBit Core / CLI Changes (proposed; not implemented here)

1. Parse `module.manifest.json` + `features.js` / `FEATURE_INVENTORY.md` metadata as the install contract.
2. Run `validateFeatureConfiguration` before copy; fail on missing prerequisites.
3. Compute dependency union (`requiredNpmDependencies`) and env union (`requiredEnvVars`) for selected features.
4. Compute migration union; apply only missing forward migrations with `{{PREFIX}}` substitution.
5. Generate Next.js route stubs only for selected `requiredRoutes.ui`.
6. Keep OAuth client secrets server-side only; never write them into frontend env templates.
7. Document that runtime feature flags remain the primary safe deselection mechanism until services are split.

## 6. Dynamic Configuration Sync

| Concern | Backend source of truth | Frontend consumption |
| :--- | :--- | :--- |
| Feature flags | `createAuthModule` `config.features` (full map) | `GET {API_PREFIX}/config` → `AuthContext.features` |
| Registration fields | `config/fields.js` + public config | `DynamicForm` / `RegisterForm` |
| Login methods | Identifier features + `identifiers.*` | Login form field selection |
| Validation / password policy | Zod + `passwordPolicy` (+ admin settings) | Client validation mirrors; server enforces |
| Theme / labels / branding | Client `createClientAuthConfig` + admin branding | `ThemeProvider`, CSS variables, `t()` |
| Provider availability | `providers.oauth.*.available` etc. | Social buttons disabled when not available |
| Routes | `APP_URL`, `API_PREFIX` | `DEFAULT_ROUTES` + host app pages |

Frontend never receives OAuth client secrets. After credential changes, restart the auth server so provider status flips to `available`.

## 7. Metadata accuracy for installers (`features.js` vs filesystem)

`FEATURE_INVENTORY.md` is generated from `features.js` registry metadata. Treat `owned*Files` as **logical ownership**, not always literal paths:

| Reality | Installer implication |
| :--- | :--- |
| Many UI pieces live in consolidated modules (`Inputs.jsx`, `PasswordForms.jsx`, `MfaForms.jsx`, `VerificationForms.jsx`, `hooks/index.js`) | Do not prune by deleting a single owned filename; ship the consolidated module or the whole customer/admin target |
| OAuth/captcha/storage/email providers are `providers/*/index.js`, not per-class files | Strip entire provider directories only when no selected feature needs that provider |
| Consent/invite/audit share `AuditRepository.js`; profile rows live in `UserRepository.js` | Prefer runtime flags over file-level exclusion |
| `module.manifest.json` env/npm lists are often **stricter** than `features.js` | Prefer **manifest** for CLI dependency/env unions; use `validateFeatureConfiguration` for prereqs |
| Do not rely exclusively on legacy `FEATURE_*` env toggles | AiBit always passes the resolved feature map into `createAuthModule` |
| Migration `005` couples MFA + recovery + passkeys; `007` couples invitations + consents + audit | Apply the whole migration if any owning feature is selected |
| Route metadata notes | Recovery-code verification uses `POST /mfa/challenge` (not a separate verify route); `GET /tenants/:tenantId/members` is mounted with membership + permission checks; shared `/otp/*` requires `email-otp` plus purpose-aware feature rules |

**Practical AiBit rule:** selective install = whole targets + feature flags + migration/env unions — not fine-grained dead-code elimination — until services/forms are split.
