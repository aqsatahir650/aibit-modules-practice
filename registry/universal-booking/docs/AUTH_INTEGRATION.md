# Authentication Integration (AiBit Auth Adapter)

The Universal Booking System does **not** implement login screens, password hashing, session tables, or JWT issuance. All authentication and authorization flows delegate to the host application's existing **AiBit Auth Module**.

## Backend Interface (`createAuthAdapter`)

Located in `server/src/modules/booking/middleware/authMiddleware.js`. Supply your adapter to `createBookingModule({ authAdapter })`:

| Method | Signature | Responsibility |
|--------|-----------|----------------|
| `getAuthenticatedUser` | `(req) => user \| null` | Extracts the verified user from `req.user` or host auth session |
| `resolveCustomerId` | `(req, user) => string \| null` | Maps user to `external_customer_id` |
| `resolveStaffId` | `(req, user) => string \| null` | Maps user to `external_user_id` on `staff_profiles` |
| `resolveTenantId` | `(req, user) => string` | Resolves tenant scope (`user.tenantId` takes precedence over headers) |
| `hasRole` | `(user, roles) => boolean` | Checks AiBit roles (`customer`, `staff`, `admin`, `super_admin`) |
| `hasPermission` | `(user, permission) => boolean` | Checks fine-grained permissions (`booking:staff`, `booking:admin`, `booking:read_all`) |
| `canAccessTenant` | `(user, tenantId) => boolean` | Prevents cross-tenant header spoofing |
| `canAccessBranch` | `(user, branchId) => boolean` | Enforces branch-level scoping for staff & managers |

## Client Interface (`createBookingAuthAdapter`)

Located in `client/src/modules/booking/adapters/authAdapter.js`. Pass into `<BookingProvider authAdapter={...} />`:

- `getCurrentUser()`: Returns current authenticated user object (or `null` for guest checkout).
- `getHeaders()`: Returns request headers (e.g., `{ Authorization: 'Bearer ...' }`) without storing credentials in `localStorage`.
- `hasRole(roles)`: Optional override for role checks.

Generated Vite and Next.js hosts read the same host globals: `window.__AIBIT_USER__` and `window.__AIBIT_AUTH_HEADERS__`. The backend remains the authorization source of truth.

Staff Portal uses `config.userAccess` from `/config`, matching Admin:
- Unauthenticated visitors see `Authentication required.` and never the staff workspace shell.
- Authenticated users without `booking:staff` or an explicitly permitted staff/admin role see a permission error.
- Authorized staff load only their permitted schedule. Branch restrictions remain enforced by the existing staff-portal APIs.

## Isolated Development Fixture

`server/src/fixtures/devAuthFixture.js` provides `x-dev-auth-role` header switching for standalone development. The shared client fixture in `client/src/modules/booking/fixtures/demoAuthFixture.js` exposes the same preview roles to both the Next.js standalone shell and the Vite preview:

- Customer
- Staff
- Branch Admin (Branch 1)
- Branch Admin (Branch 2)
- Super Admin
- Guest

These fixtures are **strictly development-only** (`NODE_ENV !== 'production'` and `enableDevAuth: true`). Branch Admin accounts are mapped onto the tenant's first and second seeded branches. Never enable or import `devAuthFixture` in production host apps. Real authorization continues to use the persisted role-permission matrix and branch assignments.
