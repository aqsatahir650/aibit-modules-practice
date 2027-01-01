# Optional Payment, Notification & Google Calendar Integrations

All external integrations are **strictly optional interfaces**. Omitting provider credentials never blocks booking creation, slot calculation, rescheduling, cancellation, staff workflows, or admin operations.

## 1. Payment Provider (`providers/paymentInterface.js`)

- Default fallback: `createNoopPaymentProvider()` (`isConfigured: false`, `mode: 'pay_at_location'`).
- Standard contract:
  - `createPaymentIntent({ booking, amountMinor, currency, mode })`
  - `verifyCallback({ body, signature })` — must verify cryptographic HMAC/webhook signature; duplicate callbacks are deduplicated idempotently in `featureControllers.js`.
  - `refund({ providerIntentId, amountMinor })`
- Included test double: `createTestPaymentAdapter({ webhookSecret })` (`providers/testPaymentAdapter.js`).

## 2. Notification Provider (`providers/notificationInterface.js`)

- Default fallback: `createNoopNotificationProvider()` (records attempts safely without throwing).
- Lifecycle and reminder jobs are queued transactionally in `{{PREFIX}}notification_outbox` with unique `dedupe_key` and exponential retry (`reminderWorker.js` / `scripts/worker.js`).
- Supply an SMTP, SendGrid, SES, or push adapter implementing `send({ channel, recipient, eventKey, dedupeKey, subject, body, payload })` to `createBookingModule({ notificationProvider })`.

## 3. Google Calendar Sync (`providers/googleCalendarAdapter.js`)

- Uses `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REFRESH_TOKEN` when present (`isConfigured: true`).
- When omitted, `isConfigured` is `false` and `createEvent`, `updateEvent`, `deleteEvent`, and `fetchBusyIntervals` return `{ skipped: true }` without failing booking transactions.
- Included test double: `createMockGoogleCalendarAdapter()` tracks created, updated, and deleted events in memory.
