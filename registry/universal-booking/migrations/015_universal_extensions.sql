-- Migration 015: Universal Booking Engine Extensions (Additive, Backward-Compatible)
-- Do NOT modify migrations 001..014.

-- 1. Extend bookings status & source enums + mobile/on-demand/approval columns
ALTER TABLE `{{PREFIX}}bookings`
  MODIFY COLUMN `status` ENUM(
    'draft',
    'pending',
    'pending_approval',
    'awaiting_payment',
    'confirmed',
    'waiting',
    'checked_in',
    'in_progress',
    'rescheduled',
    'completed',
    'cancelled',
    'rejected',
    'no_show',
    'expired'
  ) NOT NULL DEFAULT 'pending';

ALTER TABLE `{{PREFIX}}bookings`
  MODIFY COLUMN `booking_source` ENUM(
    'customer_web',
    'guest_web',
    'walk_in',
    'admin',
    'staff',
    'recurring',
    'on_demand',
    'api'
  ) NOT NULL DEFAULT 'customer_web';

ALTER TABLE `{{PREFIX}}bookings`
  ADD COLUMN `service_mode` ENUM('in_branch', 'mobile', 'online') NOT NULL DEFAULT 'in_branch' AFTER `booking_source`,
  ADD COLUMN `service_address` VARCHAR(500) NULL AFTER `service_mode`,
  ADD COLUMN `travel_buffer_minutes` INT NOT NULL DEFAULT 0 AFTER `service_address`,
  ADD COLUMN `variant_label` VARCHAR(120) NULL AFTER `travel_buffer_minutes`,
  ADD COLUMN `approved_by` VARCHAR(128) NULL AFTER `cancelled_at`,
  ADD COLUMN `approved_at` DATETIME NULL AFTER `approved_by`,
  ADD COLUMN `rejected_reason` VARCHAR(500) NULL AFTER `approved_at`;

-- 2. Custom & Configured Industry Presets
CREATE TABLE IF NOT EXISTS `{{PREFIX}}business_presets` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(64) NOT NULL DEFAULT 'default',
  `preset_key` VARCHAR(80) NOT NULL,
  `name` VARCHAR(140) NOT NULL,
  `description` VARCHAR(500) NULL,
  `is_custom` TINYINT(1) NOT NULL DEFAULT 1,
  `config_json` JSON NOT NULL,
  `created_by` VARCHAR(128) NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_preset_tenant_key` (`tenant_id`, `preset_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Service Variants (vehicle types, room tiers, package grades, custom durations/prices)
CREATE TABLE IF NOT EXISTS `{{PREFIX}}service_variants` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(64) NOT NULL DEFAULT 'default',
  `service_id` BIGINT UNSIGNED NOT NULL,
  `variant_key` VARCHAR(80) NOT NULL,
  `label` VARCHAR(120) NOT NULL,
  `duration_minutes` INT NULL,
  `price_minor` INT NULL,
  `sort_order` INT NOT NULL DEFAULT 0,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_service_variant` (`service_id`, `variant_key`),
  KEY `idx_variant_service` (`service_id`, `is_active`),
  CONSTRAINT `fk_{{PREFIX}}variant_service` FOREIGN KEY (`service_id`) REFERENCES `{{PREFIX}}services`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Staff concurrent capacity & branch service area metadata
ALTER TABLE `{{PREFIX}}staff_profiles`
  ADD COLUMN `max_concurrent_appointments` INT NOT NULL DEFAULT 1 AFTER `is_active`;

ALTER TABLE `{{PREFIX}}branches`
  ADD COLUMN `service_area_json` JSON NULL AFTER `is_active`,
  ADD COLUMN `manager_external_ids_json` JSON NULL AFTER `service_area_json`;

ALTER TABLE `{{PREFIX}}resources`
  ADD COLUMN `resource_type` VARCHAR(64) NOT NULL DEFAULT 'room' AFTER `name`,
  ADD COLUMN `quantity` INT NOT NULL DEFAULT 1 AFTER `capacity`;

-- 5. In-App Notifications Feed (customers, staff, admins)
CREATE TABLE IF NOT EXISTS `{{PREFIX}}in_app_notifications` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(64) NOT NULL DEFAULT 'default',
  `recipient_user_id` VARCHAR(128) NOT NULL,
  `recipient_role` VARCHAR(40) NOT NULL DEFAULT 'customer',
  `booking_id` BIGINT UNSIGNED NULL,
  `title` VARCHAR(180) NOT NULL,
  `message` VARCHAR(600) NOT NULL,
  `event_type` VARCHAR(80) NOT NULL,
  `is_read` TINYINT(1) NOT NULL DEFAULT 0,
  `read_at` DATETIME NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_in_app_recipient` (`tenant_id`, `recipient_user_id`, `is_read`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Refund Records (audit trail without storing raw card data)
CREATE TABLE IF NOT EXISTS `{{PREFIX}}refund_records` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(64) NOT NULL DEFAULT 'default',
  `booking_id` BIGINT UNSIGNED NOT NULL,
  `payment_reference` VARCHAR(160) NULL,
  `amount_minor` INT NOT NULL,
  `currency` VARCHAR(8) NOT NULL DEFAULT 'USD',
  `reason` VARCHAR(400) NULL,
  `status` ENUM('pending', 'processed', 'failed', 'manual') NOT NULL DEFAULT 'manual',
  `provider` VARCHAR(64) NOT NULL DEFAULT 'manual',
  `provider_refund_id` VARCHAR(160) NULL,
  `processed_by` VARCHAR(128) NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_refund_booking` (`tenant_id`, `booking_id`),
  CONSTRAINT `fk_{{PREFIX}}refund_booking` FOREIGN KEY (`booking_id`) REFERENCES `{{PREFIX}}bookings`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
