# Universal Booking integration

Universal Booking is a reusable hybrid module. It is not a complete business solution.

## Destinations

- Customer, admin and staff UI: `src/modules/universal-booking/`
- Express backend: `modules/universal-booking/`
- Tracking, migrations and templates: `aibit-integration/universal-booking/`

Admin components import customer modules through relative `../../booking/` paths, so the three UI surfaces stay nested together.

## Host authentication

The backend expects a host authentication adapter. Advanced Auth is optional.
Without Advanced Auth, populate `req.user` or pass `authAdapter` to `createBookingModule`.

## Frontend-only installations

Customer, admin or staff UI can be installed against a compatible Universal Booking API.
Set `VITE_BOOKING_API_URL` or `NEXT_PUBLIC_BOOKING_API_URL` to the external backend.

## Presets

Pass `--preset <key>` during setup. The selected preset is stored in the installation record and reused by update and repair.

Production installations do not include the standalone demo role toolbar or demo identities.
