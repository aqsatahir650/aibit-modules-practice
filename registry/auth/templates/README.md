# AiBit Full-Stack Authentication

## Frontend

Editable frontend source is installed in:

    src/modules/auth/

## Backend

Editable backend source is installed relative
to the backend project root:

    modules/auth/

Backend files include routes, controllers,
services, repositories and validation.

## Dependencies

The CLI automatically installs missing compatible
dependencies for both frontend and backend.

The legacy auth-react and auth-node packages
are not required for this installation.

## Database

Reuse the client application's existing compatible
MySQL connection.

Review the provided SQL migration before applying it.

Database migrations are not executed automatically.

## Customization

Modify the installed frontend and backend files
to meet client-specific requirements.

Commit customized source files and migrations
to the client project's Git repository.

Do not modify dependencies inside node_modules.

## Updates

Original installed source is recorded in
aibit-integration/auth/baseline/.

Do not manually edit baseline files.

## Current limitations

This preview supports registration and credential
validation.

Persistent sessions, authorization, rate limiting
and automatic update merging are not yet implemented.