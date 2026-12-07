
# AiBit Booking Module Integration

## Installed packages

- @aqsatahir650/practice-booking-node
- @aqsatahir650/practice-booking-react

## Generated configuration

- booking.config.json
- booking.theme.json

These files belong to the client application.

## Backend integration

Import createBookingModule from the booking backend package.

Provide:

- A compatible mysql2 promise database adapter.
- Booking configuration.
- A trusted host authorization provider.
- A persistent guest ownership secret.

Mount the returned router on the desired Express API path.

## Database setup

Apply the SQL migration supplied by the installed backend package:

node_modules/@aqsatahir650/practice-booking-node/database/migrations/001_initial_schema.sql

Back up existing databases before applying migrations.

## Frontend integration

Import BookingProvider and the required components from:

@aqsatahir650/practice-booking-react

Import the compiled stylesheet:

@aqsatahir650/practice-booking-react/styles.css

Provide BookingProvider with the client configuration,
theme and API base URL or authenticated API client.

## Security

The client application must supply verified authentication
and permission checks.

Do not grant administrative access using browser-supplied
roles or development headers.

## Updates

Update the installed npm package versions.

Keep client configuration and custom components outside
node_modules.

Review database migration requirements before upgrading.
