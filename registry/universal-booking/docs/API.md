# HTTP API Reference (`/api/v1/booking`)

All responses use `{ success: true, data }` or `{ success: false, error: { code, message, details } }`. Disabled features automatically return HTTP `403` with `error.code = 'FEATURE_DISABLED'`.

## Public Discovery & Availability

- `GET /config` — Feature flags, sanitized public settings, active branches, and terminology. Optional `branchId` returns the effective HQ-plus-branch profile, tax/fee/payment/dues settings, resolved policy, and branding theme.
- `GET /branches` (`multi-branch`) — Active branches and operating hours
- `GET /catalog` (`service-management`) — Categories, active services, and add-ons
- `GET /staff` (`staff-scheduling`) — Active staff profiles and branch/service assignments
- `GET /resources` (`resource-management`) — Active rooms, suites, and shared resources
- `GET /availability/slots?branchId=&serviceId=&date=&staffId=&partySize=` — Computed open time slots
- `GET /availability/overnight?branchId=&serviceId=&checkinDate=&checkoutDate=` (`overnight-reservations`)
- `POST /pricing/quote` — Authoritative server-side subtotal, coupon discount, tax, deposit, and total calculation

## Holds & Bookings

- `POST /holds` / `DELETE /holds/:holdToken` — Create or release short-lived inventory hold
- `POST /bookings` — Transactional booking creation (`Idempotency-Key` header supported)
- `POST /bookings/guest-verify` (`guest-booking`) — Verify guest booking by reference + email or signed token
- `GET /bookings/my` (`customer-booking-history`, auth required) — Customer bookings list
- `GET /bookings/:id` (owner, staff/admin, or valid `x-booking-guest-token`) — Booking detail
- `POST /bookings/:id/reschedule` (`booking-rescheduling`) — Atomic reschedule
- `POST /bookings/:id/cancel` (`booking-cancellation`) — Policy-checked cancellation

## Recurring, Packages, Groups, Waitlist, Payments & Calendar

- `POST /recurring`, `GET /recurring/my`, `POST /recurring/:ruleId/cancel` (`recurring-bookings`)
- `GET /packages`, `GET /packages/my`, `POST /packages/purchase` (`package-booking`)
- `GET /groups/sessions` (`group-bookings`)
- `POST /waitlist`, `GET /waitlist/my`, `POST /waitlist/:id/claim` (`waiting-list`)
- `POST /payments/callback` (`payment-integration`) — Verified webhook callback
- `GET /calendar/status`, `POST /calendar/connections`, `POST /calendar/sync/:bookingId` (`google-calendar`)

## Staff Portal & Admin Console

- `GET /staff-portal/schedule`, `POST /staff-portal/bookings/:bookingId/status`, `POST /staff-portal/bookings/:bookingId/items/:itemId/notes`, `POST /staff-portal/time-off` (`staff-portal`, `booking:staff`)
- `GET|POST /admin/bookings`, `POST /admin/bookings/:id/status`, `GET|POST|DELETE /admin/services`, `GET|POST /admin/branches`, `POST|DELETE /admin/holidays`, `GET|POST /admin/staff`, `GET|POST /admin/resources`, `POST|DELETE /admin/blocks`, `POST /admin/groups/sessions`, `GET|POST /admin/packages`, `GET|POST /admin/waitlist`, `GET|POST /admin/coupons`, `GET|POST /admin/settings`, `POST /admin/settings/reset`, `GET|POST /admin/themes`, `POST /admin/themes/reset`, `POST /admin/policies`, `POST /admin/custom-fields`, `GET /admin/reports`, `GET /admin/reports/export` (`booking-admin` / `booking-reports`, `booking:admin`)
