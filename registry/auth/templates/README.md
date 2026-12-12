# AiBit Full-Stack Authentication

## Frontend

Editable frontend source is installed in:

    src/modules/auth/

Wrap the application with `AiBitProvider` from
`@aqsatahir650/practice-core-react`.

## Backend

Editable backend source is installed relative
to the backend project root:

    modules/auth/

Use `mountAuthModule(app, { database })` to attach
sessions, identity middleware and `/auth` routes.

## Dependencies

The CLI installs missing compatible dependencies
for both frontend and backend.

Legacy `practice-auth-react` and `practice-auth-node`
packages are not required for this installation.

## Database

Reuse the client application's existing compatible
MySQL connection.

Review migrations under `aibit-integration/auth/migrations`
and apply them with:

    aibit migrate auth

Database migrations are never executed automatically.

## Security

- Passwords are hashed with bcrypt
- Sessions are stored in MySQL
- CSRF tokens protect state-changing requests
- Authentication endpoints are rate limited
- Public registration assigns only the customer role

## Production reverse proxy

Terminate HTTPS at the reverse proxy and forward:

- `X-Forwarded-For`
- `X-Forwarded-Proto`
- `Host`

Set `TRUST_PROXY` when the application sits behind
one or more trusted proxies.

## Customization

Modify installed frontend and backend files for
client-specific requirements.

Commit customized source and migrations to the
client repository.

Do not modify dependencies inside `node_modules`.

## Updates

Original installed source is recorded in
`aibit-integration/auth/baseline/`.

Do not manually edit baseline files.

Use `aibit update auth --dry-run` before applying
customization-safe updates.
