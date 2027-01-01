# Feature Inventory (35 Features)

All 35 features are declared in `module.manifest.json` and controlled cleanly via `BOOKING_FEATURES` (`server/src/modules/booking/config/features.js`) plus `selectMigrationsForFeatures()` (`scripts/migrate.js`). Shared-core migration `021_branch_config_overrides.sql` adds `{{PREFIX}}branch_settings` for HQ defaults with branch overrides.

| # | Feature ID | Category | Prerequisites | SQL Migration | Key Tables |
|---|------------|----------|---------------|---------------|------------|
| 1 | `appointment-booking` | Required | `service-management` | `001_shared_core.sql`, `006_appointment_booking.sql` | `{{PREFIX}}bookings`, `{{PREFIX}}booking_items`, `{{PREFIX}}booking_holds`, `{{PREFIX}}idempotency_keys` |
| 2 | `service-management` | Required | — | `003_service_management.sql` | `{{PREFIX}}service_categories`, `{{PREFIX}}services`, `{{PREFIX}}service_addons` |
| 3 | `multi-branch` | Optional | `appointment-booking` | `002_multi_branch.sql` | `{{PREFIX}}branches`, `{{PREFIX}}branch_operating_hours`, `{{PREFIX}}branch_holidays` |
| 4 | `staff-scheduling` | Optional | `appointment-booking` | `004_staff_scheduling.sql` | `{{PREFIX}}staff_profiles`, `{{PREFIX}}staff_shifts`, `{{PREFIX}}staff_breaks`, `{{PREFIX}}staff_time_off` |
| 5 | `resource-management` | Optional | `appointment-booking` | `005_resource_management.sql` | `{{PREFIX}}resources`, `{{PREFIX}}service_resources`, `{{PREFIX}}availability_blocks` |
| 6 | `multi-service-booking` | Optional | `appointment-booking`, `service-management` | Core schema | Uses `{{PREFIX}}booking_items` sequential/simultaneous windows |
| 7 | `guest-booking` | Optional | `appointment-booking` | `006_appointment_booking.sql` | `{{PREFIX}}guest_verification_tokens` |
| 8 | `recurring-bookings` | Optional | `appointment-booking` | `007_recurring_bookings.sql` | `{{PREFIX}}recurrence_rules`, `{{PREFIX}}recurrence_occurrences` |
| 9 | `group-bookings` | Optional | `appointment-booking` | `009_group_bookings.sql` | `{{PREFIX}}group_sessions`, `{{PREFIX}}group_participants` |
| 10 | `package-booking` | Optional | `appointment-booking` | `008_package_booking.sql` | `{{PREFIX}}packages`, `{{PREFIX}}customer_packages`, `{{PREFIX}}package_credit_ledger` |
| 11 | `overnight-reservations` | Optional | `appointment-booking`, `resource-management` | `005_resource_management.sql`, `006_appointment_booking.sql` | Date-range night inventory queries |
| 12 | `online-consultations` | Optional | `appointment-booking` | Core schema | `delivery_type = online/hybrid`, generated `meeting_url` |
| 13 | `walk-in-booking` | Optional | `appointment-booking`, `booking-admin` | Core schema | `booking_source = walk_in` |
| 14 | `waiting-list` | Optional | `appointment-booking` | `010_waiting_list.sql` | `{{PREFIX}}waitlist_entries` |
| 15 | `booking-rescheduling` | Optional | `appointment-booking` | Core schema | Atomic slot swap & reschedule policy checks |
| 16 | `booking-cancellation` | Optional | `appointment-booking` | Core schema | Late fee enforcement & credit/seat release |
| 17 | `booking-discounts` | Optional | `appointment-booking` | `011_booking_discounts.sql` | `{{PREFIX}}coupons`, `{{PREFIX}}pricing_rules` |
| 18 | `payment-integration` | Optional | `appointment-booking` | `012_payment_integration.sql` | `{{PREFIX}}payment_transactions` |
| 19 | `booking-reminders` | Optional | `appointment-booking` | `013_booking_reminders.sql` | `{{PREFIX}}notification_templates`, `{{PREFIX}}notification_outbox` |
| 20 | `google-calendar` | Optional | `appointment-booking` | `014_google_calendar.sql` | `{{PREFIX}}calendar_connections`, `{{PREFIX}}calendar_event_mappings` |
| 21 | `customer-booking-history` | Optional | `appointment-booking` | Core schema | Customer portal view & `/bookings/my` |
| 22 | `staff-portal` | Optional | `appointment-booking`, `staff-scheduling` | Core schema | `client/src/modules/booking-staff/*` |
| 23 | `booking-admin` | Optional | `appointment-booking`, `service-management` | Core schema | `client/src/modules/booking-admin/*` |
| 24 | `booking-reports` | Optional | `booking-admin` | Core schema | Utilization metrics & CSV export |
| 25 | `industry-presets` | Optional | `appointment-booking`, `service-management` | `015_universal_extensions.sql`, `016_preset_catalog_scoping.sql` | `{{PREFIX}}business_presets`, `{{PREFIX}}service_variants`, `preset_key` scoping + `reservation_unit` |
| 26 | `approval-bookings` | Optional | `appointment-booking` | `015_universal_extensions.sql` | `pending_approval` status + `approved_by`/`rejected_reason` |
| 27 | `on-demand-booking` | Optional | `appointment-booking` | `015_universal_extensions.sql` | `booking_source = on_demand`, `service_mode = mobile`, `travel_buffer_minutes` |
| 28 | `event-ticketing` | Optional | `appointment-booking`, `group-bookings` | `009_group_bookings.sql` | Event & ticket seat capacity reservations |
| 29 | `in-app-notifications` | Optional | `appointment-booking` | `015_universal_extensions.sql` | `{{PREFIX}}in_app_notifications` |
| 30 | `calendar-export` | Optional | `appointment-booking` | Core schema | RFC 5545 `.ics` single booking & admin schedule export |
| 31 | `customer-favorites` | Optional | `appointment-booking` | `019_policy_fields_reviews_favorites_and_events.sql` | Customer saved services |
| 32 | `booking-reviews` | Optional | `appointment-booking` | `019_policy_fields_reviews_favorites_and_events.sql` | Verified reviews and moderation |
| 33 | `realtime-updates` | Optional | `appointment-booking` | Core schema | SSE booking/availability events |
| 34 | `integration-events` | Optional | `appointment-booking` | `019_policy_fields_reviews_favorites_and_events.sql` | Outbound integration event log |
| 35 | `inventory-integration` | Optional | `appointment-booking` | `020_staff_eligibility_themes_presets_and_recipes.sql` | Optional external inventory adapter contract |

When any optional feature flag is `false`, `requireFeature(featureId)` rejects API calls to that feature's endpoints with HTTP `403` (`FEATURE_DISABLED`), and `selectMigrationsForFeatures(features)` excludes its standalone migration file.
