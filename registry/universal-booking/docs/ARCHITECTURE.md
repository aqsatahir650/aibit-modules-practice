# Architecture & Concurrency Model

## Layer Separation

1. **Routes & Middleware** (`routes/createBookingRouter.js`, `middleware/`): Rate limiting, AiBit auth context binding, feature flag gating (`requireFeature`), and centralized safe error mapping (`errorHandler.js`).
2. **Controllers** (`controllers/`): Request extraction, ownership verification (`assertBookingAccess`), and response formatting (`{ success: true, data }`).
3. **Domain Services** (`services/`): Pure business rules (`availabilityService`, `pricingService`, `bookingService`, `recurringService`, `packageService`, `groupService`, `waitlistService`, `notificationOutboxService`, `calendarSyncService`, `reportService`).
4. **Repositories** (`repositories/`): Parameterized `mysql2/promise` SQL statements with explicit table prefix substitution via `tbl(prefix, name)`.

## Concurrency & Double-Booking Prevention

- **Row Locking**: Inside `repos.withTransaction()`, `lockInventoryForTransaction({ staffIds, resourceIds }, conn)` acquires `SELECT ... FOR UPDATE` locks on referenced staff profiles and resources in deterministic sorted ID order (preventing deadlocks).
- **Group Capacity**: `lockSessionForUpdate` acquires a `FOR UPDATE` row lock on `{{PREFIX}}group_sessions` before checking `max_capacity - booked_seats`.
- **Package Credits**: `lockCustomerPackageForUpdate` acquires a `FOR UPDATE` row lock on `{{PREFIX}}customer_packages` before deducting credits and appending an immutable `{{PREFIX}}package_credit_ledger` row.
- **Occupancy Windows**: Buffers (`buffer_before_minutes`, `prep_minutes`, `cleanup_minutes`, `buffer_after_minutes`) expand `[start_at, end_at]` into `[occupied_start_at, occupied_end_at]` so collisions include turnaround time.
- **Idempotency**: `{{PREFIX}}idempotency_keys` hashes request payloads (`sha256Hex`) and replays stored booking responses on retries while rejecting mismatched payload reuse (`409 CONFLICT_IDEMPOTENCY_MISMATCH`).

## Timezone & DST Handling

- Every branch stores an IANA timezone (e.g., `America/New_York`).
- All booking timestamps are normalized to UTC (`DATETIME(3)` with `timezone: 'Z'` on the MySQL pool) via `localDateTimeToUtc` using `Intl.DateTimeFormat` offset resolution (DST-safe).
