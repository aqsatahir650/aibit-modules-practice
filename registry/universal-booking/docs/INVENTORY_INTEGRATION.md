# Optional Inventory Integration Contract

The **AiBit Universal Booking & Appointment Management** module does **not** own inventory products, warehouses, SKU catalogs, stock ledgers, or purchase orders. When an external Inventory module is installed in the host application, it integrates solely through the adapter contract defined in `server/src/modules/booking/providers/inventoryInterface.js` and the external reference table `{{PREFIX}}booking_item_material_refs`.

## 1. Strict Architectural Boundary

- **Owned by Booking**: Appointments, booking items, service recipes lookup trigger, idempotent external reference tracking (`booking_item_material_refs`), and domain lifecycle events (`booking.item.completion_requested`, `booking.item.completed`).
- **Owned by External Inventory Module**: Products, batches/lots, stock quantities, warehouses, unit conversions, recipes/BOM definitions, cost valuation, and stock deduction/reversal ledgers.
- **Standalone Mode**: When no `inventoryProvider` is supplied to `createBookingModule({ inventoryProvider })`, `createNullInventoryAdapter()` sets `isInstalled: false`. All bookings and item completions succeed cleanly with zero inventory tables, warnings, or fake UI.

## 2. Adapter Interface Methods

Supply an adapter object implementing any subset of the contract to `normalizeInventoryAdapter(adapter)`:

| Method | Purpose | Default Null Return |
| --- | --- | --- |
| `getServiceRecipe({ tenantId, serviceId, variantKey })` | Returns external recipe/BOM lines for a service or variant | `null` |
| `estimateMaterials({ tenantId, serviceId, variantKey, quantity })` | Estimates consumable quantities & optional cost | `{ materials: [], estimatedCostMinor: 0 }` |
| `checkStockAvailability({ tenantId, branchId, materials })` | Checks external stock before reservation/completion | `{ available: true, shortages: [] }` |
| `reserveMaterials({ tenantId, branchId, bookingItemId, idempotencyKey, materials })` | Reserves consumables ahead of service | `{ reserved: false, externalReservationId: null }` |
| `confirmConsumption({ tenantId, branchId, bookingItemId, idempotencyKey, materials, externalReservationId })` | Commits actual consumption upon completion | `{ consumed: false, externalConsumptionId: null }` |
| `releaseReservation({ tenantId, branchId, externalReservationId, idempotencyKey })` | Releases held consumables on cancellation | `{ released: false }` |
| `reverseConsumption({ tenantId, branchId, externalConsumptionId, idempotencyKey, reason })` | Reverses consumption on refund/correction | `{ reversed: false }` |

## 3. External Reference Table (`{{PREFIX}}booking_item_material_refs`)

Migration `020_staff_eligibility_themes_presets_and_recipes.sql` creates only a lightweight correlation table:

- `tenant_id`, `booking_item_id` (FK to `{{PREFIX}}booking_items`)
- `idempotency_key` — unique per tenant; defaults to `booking_item:<bookingItemId>`
- `external_reservation_id`, `external_consumption_id` — opaque IDs returned by the Inventory module
- `status` — `'pending' | 'reserved' | 'consumed' | 'failed' | 'reversed'`
- `materials_json` — snapshot of SKU/quantity/unit lines submitted
- `last_error` — truncated error message if the external inventory call failed

## 4. Idempotency & Failure Isolation

1. `POST /admin/bookings/:id/items/:itemId/complete-with-materials` builds the idempotency key `booking_item:<itemId>`.
2. If a `booking_item_material_refs` record already exists with `status: 'consumed'`, the external `confirmConsumption` call is skipped so duplicate retries never double-deduct stock.
3. If the external Inventory adapter throws or returns a failure, the error is captured in `booking_item_material_refs` (`status: 'failed'`, `last_error`) and **the booking item completion still succeeds** so front-desk operations are never blocked by an external inventory outage.
4. Lifecycle events are emitted through `integrationEventService` (durable outbox table `{{PREFIX}}integration_events`):
   - `booking.item.completion_requested`
   - `booking.item.completed`

## 5. Conditional UI Visibility

- `GET /config` returns `integrations: { inventoryInstalled: Boolean, inventoryProvider: string }`.
- `AdminBookings.jsx` renders the **Complete w/ Materials** action and inline SKU/quantity panel **strictly when `inventoryInstalled === true`**.
- No inventory screens, stock counts, or product management tabs are rendered when `inventoryInstalled === false`.

## 6. API Endpoints

- `GET /admin/inventory/status` — Returns `{ inventoryInstalled, providerName }`.
- `GET /admin/services/:id/recipe?variantKey=` — Proxies to `inventoryProvider.getServiceRecipe(...)` when installed.
- `POST /admin/bookings/:id/items/:itemId/complete-with-materials` — Completes the item, records idempotent material consumption via the adapter, persists the external reference row, and emits lifecycle events.
