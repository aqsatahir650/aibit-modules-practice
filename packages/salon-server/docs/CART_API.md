# Persistent Booking Cart API

Backend-owned cart for customer app + website. **Does not lock appointment slots.**
Checkout reuses existing `AppointmentService.create` paths (normal / multi-day / offer).

## Auth headers

| Context | Headers |
|---|---|
| Logged-in customer | `Authorization: Bearer <access_token>` |
| Guest | `X-Guest-Cart-Token: <token>` |
| Guest first visit | Omit token → `GET/POST` returns `guestToken` in body **and** `X-Guest-Cart-Token` response header; client must persist it |

Cart is scoped per `(owner, salonId)`. Logout does **not** clear carts. Guest cart survives app restart via stored token. User cart persists on account across devices.

**Checkout** (`POST /api/v1/cart/checkout`) and **merge** require authenticated customer.

## Endpoints

| Method | Path | Auth |
|---|---|---|
| GET | `/api/v1/cart?salonId=` | optionalAuth + guest token |
| POST | `/api/v1/cart/items` | optionalAuth + guest token |
| PATCH | `/api/v1/cart/items/:id` | optionalAuth + guest token |
| DELETE | `/api/v1/cart/items/:id` | optionalAuth + guest token |
| DELETE | `/api/v1/cart?salonId=` | optionalAuth + guest token |
| POST | `/api/v1/cart/merge` | authenticate |
| POST | `/api/v1/cart/validate` | optionalAuth + guest token |
| POST | `/api/v1/cart/checkout` | authenticate |
| GET | `/api/v1/appointments/availability?...&includeCartConflicts=1&editingCartItemId=` | optionalAuth + guest token |

Naming: responses use **camelCase** (backend convention). Request bodies accept **camelCase or snake_case**.

## Guest token strategy

1. Backend generates opaque hex token (`randomToken(24)`) when a guest cart is created.
2. Client stores token (secure storage / localStorage) and sends `X-Guest-Cart-Token` on every cart/availability call.
3. On login: `POST /api/v1/cart/merge` with `{ salonId, guestToken }` (or rely on header).
4. Merge policy: move guest items into user cart; drop exact duplicates (same booking fingerprint); keep non-duplicates.

## Error codes (validate / checkout failed items)

```
SERVICE_INACTIVE
PROFESSIONAL_INACTIVE
SLOT_TAKEN
SLOT_OUTSIDE_HOURS
OFFER_EXPIRED
OFFER_INACTIVE
PRICE_CHANGED          // includes oldPrice, newPrice
SALON_MISMATCH
INVALID_CART_ITEM
CART_INTERNAL_CONFLICT
```

Each error may include `field`, `serviceId`, `dayNumber` for targeted edit UX.

---

## Examples

### Add normal item

```http
POST /api/v1/cart/items
Authorization: Bearer <token>
Content-Type: application/json

{
  "bookingType": "normal",
  "salonId": "11111111-1111-1111-1111-111111111111",
  "schedulingMode": "continuous",
  "services": [
    {
      "serviceId": "22222222-2222-2222-2222-222222222222",
      "professionalId": "33333333-3333-3333-3333-333333333333",
      "allowAnyProfessional": false,
      "date": "2026-11-20",
      "startTime": "10:00",
      "endTime": "11:00",
      "dayNumber": 1,
      "durationMinutes": 60,
      "priceSnapshot": 100
    }
  ],
  "pricingSnapshot": {
    "currency": "USD",
    "subtotal": 100,
    "discount": 0,
    "tax": 0,
    "total": 100
  }
}
```

### Add offer item

```http
POST /api/v1/cart/items
X-Guest-Cart-Token: <guest-token>
Content-Type: application/json

{
  "bookingType": "offer",
  "salonId": "11111111-1111-1111-1111-111111111111",
  "offerId": "44444444-4444-4444-4444-444444444444",
  "schedulingMode": "continuous",
  "packageManageMode": "all",
  "services": [
    {
      "serviceId": "22222222-2222-2222-2222-222222222222",
      "professionalId": "33333333-3333-3333-3333-333333333333",
      "date": "2026-11-20",
      "startTime": "10:00",
      "endTime": "11:00",
      "dayNumber": 1,
      "durationMinutes": 60,
      "priceSnapshot": 80
    },
    {
      "serviceId": "55555555-5555-5555-5555-555555555555",
      "professionalId": "33333333-3333-3333-3333-333333333333",
      "date": "2026-11-21",
      "startTime": "10:00",
      "endTime": "11:00",
      "dayNumber": 2,
      "durationMinutes": 60,
      "priceSnapshot": 0
    }
  ],
  "daySelections": [
    { "dayNumber": 1, "date": "2026-11-20", "startTime": "10:00", "endTime": "11:00" },
    { "dayNumber": 2, "date": "2026-11-21", "startTime": "10:00", "endTime": "11:00" }
  ],
  "pricingSnapshot": { "currency": "USD", "subtotal": 200, "discount": 40, "tax": 0, "total": 160 },
  "offerPolicySnapshot": {
    "allowCancel": true,
    "allowReschedule": true,
    "paymentMethods": ["cash", "card"]
  }
}
```

### Validate mixed cart

```http
POST /api/v1/cart/validate
Authorization: Bearer <token>
Content-Type: application/json

{
  "salonId": "11111111-1111-1111-1111-111111111111",
  "itemIds": ["uuid-offer", "uuid-normal-1"],
  "paymentMethod": "cash"
}
```

```json
{
  "success": true,
  "data": {
    "ok": false,
    "canCheckoutPartial": true,
    "items": [
      {
        "cartItemId": "uuid-offer",
        "ok": true,
        "errors": [],
        "pricing": { "total": 160, "currency": "USD" }
      },
      {
        "cartItemId": "uuid-normal-1",
        "ok": false,
        "errors": [
          {
            "code": "SLOT_TAKEN",
            "field": "start_time",
            "serviceId": "22222222-2222-2222-2222-222222222222",
            "message": "This time slot is no longer available"
          }
        ]
      }
    ]
  }
}
```

### Availability with cart conflict

```http
GET /api/v1/appointments/availability?date=2026-11-20&professionalIds=3333...&durationMinutes=60&salonId=1111...&includeCartConflicts=1&editingCartItemId=<optional>
Authorization: Bearer <token>
```

Response professionals entries include:

- `slots`: string[] of **selectable** times (booked + own cart conflicts excluded) — unchanged for legacy clients when `includeCartConflicts` is off
- `slotDetails` (when `includeCartConflicts=1`):

```json
{
  "start": "10:00",
  "end": "11:00",
  "available": false,
  "reason": "CART_CONFLICT",
  "conflictCartItemId": "uuid"
}
```

`CART_CONFLICT` is per-owner only and never blocks other customers.

### Partial checkout

```http
POST /api/v1/cart/checkout
Authorization: Bearer <token>
Content-Type: application/json

{
  "salonId": "11111111-1111-1111-1111-111111111111",
  "itemIds": ["uuid-offer", "uuid-normal-fail"],
  "paymentMethod": "cash",
  "paymentIntentId": null
}
```

```json
{
  "success": true,
  "data": {
    "ok": false,
    "booked": [
      {
        "cartItemId": "uuid-offer",
        "bookingType": "offer",
        "appointmentIds": ["..."],
        "groupBookingId": "...",
        "referenceId": "APT-...",
        "paymentHold": false
      }
    ],
    "failed": [
      {
        "cartItemId": "uuid-normal-fail",
        "errors": [{ "code": "SLOT_TAKEN", "message": "..." }]
      }
    ]
  }
}
```

Successful items are removed from the cart; failed items remain.

### Targeted PATCH (professional only)

```http
PATCH /api/v1/cart/items/<itemId>
Content-Type: application/json

{
  "serviceId": "22222222-2222-2222-2222-222222222222",
  "professionalId": "66666666-6666-6666-6666-666666666666"
}
```

---

## Card payment checkout sequence

Existing appointment payment patterns are reused. Cart does **not** invent a new Stripe flow.

### Cash
`paymentMethod: "cash"` → creates confirmed appointments with `payment_status: unpaid` (pay at salon).

### Card — recommended for multi-item / multi-day
1. `POST /api/v1/cart/checkout` with `paymentMethod: "card"` and **no** `paymentIntentId`
2. Backend creates **payment holds** (`isPaymentHold`) via existing create path
3. Client: `POST /api/v1/payments/intents` with primary `appointmentId` (group-aware amount)
4. Client: `POST /api/v1/appointments/:id/confirm-payment` `{ paymentIntentId }`

Holds still respect the existing **30-minute** payment-hold TTL (cart drafts themselves do not expire in v1).

### Card — single selected item with pre-created intent
1. Quote via `POST /api/v1/bookings/quote`
2. `POST /api/v1/payments/intents`
3. `POST /api/v1/cart/checkout` with `paymentMethod: "card"` + `paymentIntentId`
4. Only **one** cart item may be checked out with a single intent (enforced)

### Constraint called out
Partial multi-item card checkout with **one** shared PaymentIntent is not supported (amounts/groups differ). Checkout items one-at-a-time with an intent, or use the hold → confirm sequence above.

---

## Compatibility notes

- Existing `POST /api/v1/appointments` is unchanged.
- Availability without `includeCartConflicts` is unchanged (`slots: string[]` only).
- Favorites / payment holds / admin POS flows are untouched.
- No automatic cart TTL in this slice (optional later).
