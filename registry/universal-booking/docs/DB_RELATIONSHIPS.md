# Database Relationships (MySQL 8+ / InnoDB)

All tables use the configurable `{{PREFIX}}` prefix (default `ub_`). The schema is strictly additive across migrations `001` through `020`.

## 1. Core Booking, Catalog & Branches

```mermaid
erDiagram
  branches ||--o{ branch_operating_hours : "has"
  branches ||--o{ branch_holidays : "has"
  branches ||--o{ bookings : "hosts"
  branches ||--o{ resources : "contains"
  service_categories ||--o{ services : "groups"
  services ||--o{ service_variants : "has"
  services ||--o{ service_addons : "has"
  services ||--o{ service_resources : "requires"
  resources ||--o{ service_resources : "mapped to"
  bookings ||--|{ booking_items : "contains"
  bookings ||--o{ booking_status_history : "logs"
  booking_items ||--o{ booking_item_resources : "reserves"
  services ||--o{ booking_items : "snapshotted as"
```

## 2. Staff Eligibility, Schedules & Time Off (incl. Migration 020)

Precedence when evaluating whether a staff member can perform a service at a branch:
1. Must be active and explicitly assigned to the target branch (`staff_branches`).
2. Explicit exclusion in `staff_service_exclusions` blocks eligibility (overrides direct & category assignments).
3. Direct assignment in `staff_services` grants eligibility (with optional custom price/duration overrides).
4. Category specialization in `staff_category_specializations` grants eligibility. If `auto_inherit_new_services = 0`, services created after `assigned_at` are excluded.
5. Otherwise ineligible.

```mermaid
erDiagram
  staff_profiles ||--o{ staff_branches : "assigned to"
  branches ||--o{ staff_branches : "includes"
  staff_profiles ||--o{ staff_category_specializations : "specializes in"
  service_categories ||--o{ staff_category_specializations : "inherited by"
  staff_profiles ||--o{ staff_services : "directly offers"
  services ||--o{ staff_services : "offered by"
  staff_profiles ||--o{ staff_service_exclusions : "excluded from"
  services ||--o{ staff_service_exclusions : "blocked for"
  staff_profiles ||--o{ staff_shifts : "works"
  staff_profiles ||--o{ staff_breaks : "takes"
  staff_profiles ||--o{ staff_time_off : "requests"
```

## 3. Custom Presets, Themes & Version History

Themes persist independently from industry presets so switching presets never overwrites custom brand styling.

```mermaid
erDiagram
  business_presets {
    bigint id PK
    varchar preset_key UK
    varchar name
    tinyint is_custom
    enum status "draft|active|archived"
  }
  themes ||--o{ theme_versions : "snapshots"
  themes {
    bigint id PK
    varchar tenant_id
    bigint branch_id "nullable"
    enum scope "global|customer_booking|customer_portal|admin|staff"
    json tokens_json
    int version
  }
  theme_versions {
    bigint id PK
    bigint theme_id FK
    int version
    json tokens_json
    varchar note
  }
```

## 4. Packages & Multi-Day Visit Items

```mermaid
erDiagram
  packages ||--o{ package_services : "legacy link"
  packages ||--o{ package_items : "scheduled items"
  services ||--o{ package_items : "included in"
  packages ||--o{ customer_packages : "purchased as"
  customer_packages ||--o{ package_credit_ledger : "tracks"
  package_items {
    bigint id PK
    bigint package_id FK
    bigint service_id FK
    varchar variant_key
    int day_number
    varchar visit_label
    int quantity
    int allocation_bps
    int sort_order
  }
```

## 5. Payments, Outbox & External Inventory References

Booking holds **zero** inventory product/stock tables. Only opaque external correlation references are persisted in `booking_item_material_refs`.

```mermaid
erDiagram
  bookings ||--o{ payment_transactions : "records"
  booking_items ||--o{ booking_item_material_refs : "external ref"
  bookings ||--o{ booking_reviews : "verified by"
  booking_item_material_refs {
    bigint id PK
    varchar tenant_id
    bigint booking_item_id FK
    varchar idempotency_key UK
    varchar external_reservation_id
    varchar external_consumption_id
    enum status "pending|reserved|consumed|failed|reversed"
    json materials_json
    varchar last_error
  }
```
