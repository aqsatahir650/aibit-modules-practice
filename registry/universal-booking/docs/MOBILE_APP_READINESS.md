# Mobile App Readiness Guide (React Native + Expo)

This document prepares the **AiBit Universal Booking & Appointment Management** backend and shared JavaScript utilities for a future standalone **React Native + Expo** mobile application (separate from the Next.js web app). No mobile application code is generated here.

## 1. REST API Base & Versioning

- Default base prefix: `/api/v1/booking` (configurable via `BOOKING_API_PREFIX`).
- All JSON responses follow a consistent envelope:
  - Success: `{ "success": true, "data": <payload> }`
  - Error: `{ "success": false, "error": { "code": "<ERROR_CODE>", "message": "<human readable>", "details": <optional> } }`
- Pagination (list endpoints such as `/admin/bookings`, `/admin/customers`, `/admin/ledger`): pass `limit` and `offset` query params (or `page`/`limit` where supported) and read `{ items, total }` from `data`.

## 2. Authentication & Session Headers

Do **not** rely on browser cookies in React Native. Use explicit request headers populated by a mobile auth adapter wrapping `expo-secure-store`:

| Purpose | Header | Notes |
| --- | --- | --- |
| Signed-in user (customer, staff, admin) | `Authorization: Bearer <jwt_or_host_token>` | Host auth middleware validates token and populates `req.user` (`id`, `tenantId`, `roles`, `branchIds`). Client headers can **never** override `user.tenantId`. |
| Guest booking lookup / cancel / reschedule | `x-booking-guest-token: <token>` | Obtained when creating a guest booking or via guest lookup verification. |
| Persistent shared booking cart | `x-booking-cart-session: <uuid>` | Store a UUIDv4 in `AsyncStorage` / `SecureStore`. On login, call `POST /cart/merge` to merge guest items into the authenticated customer cart without duplicates. |
| Idempotent booking/payment writes | `Idempotency-Key: <uuid>` | Prevents duplicate bookings on mobile network retries. |

## 3. Core Endpoints for Mobile Clients

### Discovery & Configuration
- `GET /config` — Returns active preset key, `features`, `capabilities`, `settings` (terminology, `bookingModels`, `resourceTypes`, `customerFields`), `branches`, `integrations` (`paymentProvider`, `paymentConfigured`), and permission-filtered `adminExperience`.
- `GET /presets` — Lists built-in (16) and custom presets.
- `GET /branches` — Active locations / properties / depots.
- `GET /catalog?branchId=&categoryId=` — Categories and offerings.
- `GET /staff?branchId=&serviceId=` — Eligible providers.
- `GET /resources?branchId=&serviceId=` — Rooms, bays, vehicles, courts, equipment.

### Availability & Shared Booking Cart
- `GET /availability/slots?branchId=&serviceId=&date=&staffId=&resourceId=`
- `GET /availability/calendar?branchId=&month=&items=...`
- `POST /availability/together-schedules` — Coordinated multi-service slot discovery.
- `GET /availability/overnight?branchId=&serviceId=&checkinDate=&checkoutDate=&resourceId=`
- `POST /pricing/quote` — Server-authoritative subtotal, discounts, fees, taxes, deposit due.
- `GET /cart`, `POST /cart/items`, `PATCH /cart/items/:itemId`, `DELETE /cart/items/:itemId`, `DELETE /cart`, `POST /cart/merge`, `POST /cart/revalidate`

### Customer Bookings & Engagement
- `POST /holds` / `DELETE /holds/:holdToken` — Short-lived slot holds.
- `POST /bookings` — Creates booking (works with `paymentProvider: 'none'` for pay-at-location, cash, bank transfer, or free bookings).
- `GET /bookings/my`, `GET /bookings/:idOrRef`, `POST /bookings/:id/reschedule`, `POST /bookings/:id/cancel`
- `GET /bookings/:id/payments` / `POST /bookings/:id/payments/intent` (only when `integrations.paymentConfigured === true`)
- `GET /favorites`, `POST /favorites`, `DELETE /favorites/:id`
- `GET /reviews`, `POST /reviews`
- `GET /memberships`, `GET /memberships/my`

### Staff Portal (Role: `staff` / `admin`)
- `GET /staff/me/schedule`, `POST /staff/me/blocks`, `POST /staff/bookings/:id/status`

### Admin / Operations App (Optional Mobile Manager Mode)
- `GET /admin/reports`, `GET /admin/bookings`, `POST /admin/bookings`, `POST /admin/bookings/:id/status`, `POST /admin/bookings/:id/payments`, `POST /admin/bookings/:id/refund`, `POST /admin/presets/apply`, `GET /admin/resources`, `POST /admin/blocks`

## 4. Preset-Driven Mobile Navigation

Do not hardcode 16 separate tab bars in Expo. Call `GET /config` on app boot and build navigation dynamically:
- **Customer App**: Read `data.settings.terminology`, `data.settings.bookingModels`, and `data.capabilities`:
  - Show **Browse by Provider** tab only when `capabilities.supportsStaffSelection === true`.
  - Switch date picker between **single slot**, **date range (check-in → check-out / pickup → return)** (`supportsOvernight`), or **class schedule** (`supportsGroupSessions`).
  - Show **Memberships** tab only when `capabilities.supportsMemberships === true`.
  - Show **Online Card Payment** step only when `integrations.paymentConfigured === true`; otherwise offer **Pay at Location / Confirm Booking** seamlessly.
- **Staff / Manager App**: Render screens directly from `data.adminExperience.groups`, `items`, `allowedTabIds`, `dashboard.kpis`, and `calendar.defaultView`.

## 5. Realtime Updates (SSE & Mobile Polling Fallback)

- Endpoint: `GET /events/stream` emits Server-Sent Events (`booking.created`, `booking.updated`, `payment.recorded`, `queue.updated`) scoped by authenticated tenant/branch.
- React Native's built-in `fetch` does not expose a native browser `EventSource` in all runtimes. Recommended strategy:
  1. Use an SSE polyfill (e.g. `react-native-sse`) with `Authorization: Bearer` headers and `Last-Event-ID` reconnection when foregrounded.
  2. Automatically pause the stream when `AppState` enters `background` and fall back to lightweight interval polling on `GET /bookings/my` or `GET /admin/bookings?since=<iso>` if the SSE stream drops on flaky cellular connections.
  3. Trigger push notifications (Expo Push / FCM / APNs) via the backend's durable `integrationEventService` outbox worker for background alerts.

## 6. Reusable Pure JavaScript Utilities

These files contain zero DOM/browser-only dependencies (or cleanly accept injected storage/headers) and can be shared directly via a workspace package or copied into the Expo app:

- `client/src/modules/booking/services/bookingApiClient.js` — Framework-agnostic `fetch` wrapper (pass `apiBaseUrl` and async `getHeaders`).
- `client/src/modules/booking/utils/sharedBookingDedupe.js` — Stable service-ID duplicate detection and conflict metadata for shared cart behavior across Service-first and Provider-first discovery.
- `client/src/modules/booking/utils/formatters.js` — Currency (`formatMoney`), date/time, status, and payment display helpers.
- `client/src/modules/booking/utils/customerFormValidator.js` — Client-side validation matching backend `validation/schemas.js`.

## 7. Recommended Standalone Expo Layout

```text
apps/booking-mobile/
  app.config.ts
  src/
    adapters/
      authAdapter.ts        # expo-secure-store Bearer + guest token + cart UUID
      apiClient.ts          # wraps shared bookingApiClient.js with EXPO_PUBLIC_BOOKING_API_URL
    navigation/
      RootNavigator.tsx     # dynamically builds tabs from GET /config capabilities
    screens/
      DiscoverScreen.tsx    # Service-first / Provider-first / Date-range discovery
      CartCheckoutScreen.tsx
      MyBookingsScreen.tsx
      StaffScheduleScreen.tsx
      ManagerOverviewScreen.tsx
    services/
      realtimeClient.ts     # SSE with AppState pause + polling fallback
```

## 8. Payment Provider Portability

`paymentProvider` sits behind an abstract server interface (`createPaymentIntent`, `confirmPayment`, `refundPayment`, `verifyWebhook`). Booking creation, manual desk entry, walk-in queues, deposits due, and ledger accounting all succeed when `paymentProvider === 'none'` (no Stripe keys configured). Mobile checkout should check `config.integrations.paymentConfigured` before rendering card collection UI.

## 9. Theme Token Mapping for React Native / Expo

`GET /config` returns validated, XSS-safe design tokens under `data.brandingTheme` (plus scope overrides in `data.scopedThemes`). Because the schema contains numeric radii/sizes and `#RRGGBB` hex colors rather than raw CSS strings, map them directly to a React Native `ThemeProvider` / `StyleSheet`:

| Web Token (`data.brandingTheme.tokens_json`) | CSS Variable | React Native / Expo Style Property |
| --- | --- | --- |
| `colors.primary` | `--ub-primary` | Primary button background, active tab tint |
| `colors.secondary` | `--ub-secondary` | Secondary button text, subtle accents |
| `colors.accent` | `--ub-accent` | Highlight indicators, focus rings, switches |
| `colors.background` | `--ub-bg` | Screen container `backgroundColor` |
| `colors.surface` | `--ub-surface` | Card / sheet / modal `backgroundColor` |
| `colors.text` | `--ub-text` | Primary `Text` `color` |
| `colors.mutedText` | `--ub-text-muted` | Helper / caption `Text` `color` |
| `colors.border` | `--ub-border` | `borderColor` for cards, inputs, dividers |
| `colors.success` / `warning` / `error` | `--ub-success` / `--ub-warning` / `--ub-danger` | Status badges, toast banners, inline validation |
| `typography.baseSizePx` | *(base scale)* | `fontSize` for body copy (clamp 12–20) |
| `typography.headingWeight` | *(display weight)* | `fontWeight` as string (`String(headingWeight)`) |
| `typography.lineHeight` | *(line scale)* | `lineHeight: Math.round(baseSizePx * lineHeight)` |
| `appearance.buttonRadiusPx` | `--ub-radius-sm` | Button `borderRadius` |
| `appearance.inputRadiusPx` | `--ub-input-radius` | `TextInput` `borderRadius` |
| `appearance.cardRadiusPx` | `--ub-radius-md` | Card / bottom-sheet `borderRadius` |
| `appearance.borderWidthPx` | *(border width)* | `borderWidth` (0–3) |
| `mode` | `data-ub-theme` | `light` / `dark` / `useColorScheme()` when `system` |

Notes for Expo clients:
- Fonts listed in `ALLOWED_FONTS` map to your loaded `expo-font` family names (fall back to system font when unavailable).
- Only render `logoLightUrl` / `logoDarkUrl` after verifying `https://` or `http://` schemes; never evaluate arbitrary CSS strings.
- Prefer `data.scopedThemes.customer_booking` (or branch override if resolved server-side) over `global` when rendering the customer booking flow.

