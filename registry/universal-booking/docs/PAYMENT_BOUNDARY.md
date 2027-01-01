# Payment & Ledger Boundary

The **AiBit Universal Booking & Appointment Management** module manages booking totals, deposits due, payment allocations, refunds, dues, waivers, and an internal double-entry-style booking ledger. External payment gateway execution is decoupled behind `server/src/modules/booking/providers/paymentInterface.js`.

## 1. Boundary Definition

- **Owned by Booking**:
  - Server-authoritative quotes (subtotal, discounts, taxes, fees, deposit due, total).
  - Booking payment state (`unpaid`, `pay_at_location`, `deposit_paid`, `partially_paid`, `paid`, `partially_refunded`, `refunded`).
  - Internal ledger entries, dues tracking, manual payment receipts (cash, bank transfer, POS terminal), and auditable due waivers.
  - Idempotent webhook event storage (`{{PREFIX}}payment_webhook_events`) and payment transaction references (`{{PREFIX}}payment_transactions`).
- **Owned by External Payment Provider / Module**:
  - Card tokenization, PCI-DSS compliant checkout sessions, 3DS challenges, live charges, disputes/chargebacks, payouts, and electronic refund settlement.

## 2. Default No-Op / Pay-at-Location Behavior

When no live payment adapter is configured (`createNoopPaymentProvider()`):

- `isConfigured` and `isLiveConfigured` are `false`.
- `pay_at_location` bookings succeed cleanly with `status: 'pay_at_location'` and `liveProcessed: false`.
- Online card requests **never** falsely report a charge as processed (`status: 'unconfigured'`, `liveProcessed: false`).
- Refunds return `status: 'pending_manual_refund'` and `electronicRefundProcessed: false` so staff settle externally and record manual confirmation.

## 3. Provider Contract Methods

| Method | Purpose |
| --- | --- |
| `createPaymentSession({ bookingReference, amountMinor, currency, paymentMethod, returnUrl, cancelUrl, idempotencyKey })` | Starts an external checkout session or returns `pay_at_location` / `unconfigured` metadata |
| `getPaymentSessionStatus(sessionReference)` | Polls external session status |
| `createPaymentIntent({ booking, amountMinor, currency, mode })` | Backwards-compatible intent alias wrapping `createPaymentSession` |
| `verifyCallback(reqOrPayload)` | Verifies provider webhook signature before updating booking ledger |
| `refund({ amountMinor, currency, reason })` | Triggers electronic refund or returns `pending_manual_refund` |

## 4. Client & Mobile UI Rules

- Check `GET /config` → `integrations.paymentConfigured` before rendering online card collection UI.
- Always allow `pay_at_location` / desk collection workflows when enabled by policy, regardless of gateway configuration.
- Send `Idempotency-Key` headers on booking creation and payment writes to avoid double submission on flaky networks.

## 5. Production Readiness Note

Stripe (`stripePaymentAdapter.js`) is implemented behind the same contract, but live Stripe API charges and webhook signature verification are **not executed** in sandbox/memory preview environments without live credentials and webhook tunnels. Run end-to-end verification in a staging environment with Stripe test keys before enabling live card payments.
