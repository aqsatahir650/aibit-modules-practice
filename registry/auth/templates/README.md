# AiBit Hybrid Authentication

## Frontend

Editable authentication source files are installed in:

    src/modules/auth/

Import Login and Register from the local module.

The frontend uses CSS Modules and does not require Tailwind CSS.

## Backend

Backend package:

    @aqsatahir650/practice-auth-node@1.1.0

Reuse your existing Express application and compatible MySQL connection.

## Database

Review the provided SQL migration before applying it.

Database migrations are not executed automatically.

## Customization

Edit components, hooks, API services, configuration and styles
inside src/modules/auth/.

## Integration

See frontend-integration.txt and backend-integration.txt.

These templates must be adapted to the existing application.

## Current limitations

The current backend validates login credentials but does not
provide persistent authentication sessions, logout or current-user
endpoints.