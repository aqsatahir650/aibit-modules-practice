-- Migration 019: Complete policy advance-payment columns, customer favorites,
-- verified booking reviews, payment webhook deduplication, and integration event outbox.
-- Note: Previously applied migrations (001-018) are intentionally preserved untouched.

ALTER TABLE `{{PREFIX}}policies`
  ADD COLUMN `advance_payment_mode` VARCHAR(32) NOT NULL DEFAULT 'none' AFTER `deposit_bps`,
  ADD COLUMN `deposit_fixed_minor` INT NOT NULL DEFAULT 0 AFTER `advance_payment_mode`,
  ADD COLUMN `deposit_calculation_base` VARCHAR(32) NOT NULL DEFAULT 'after_tax_discount' AFTER `deposit_fixed_minor`,
  ADD COLUMN `deposit_min_minor` INT NULL AFTER `deposit_calculation_base`,
  ADD COLUMN `deposit_max_minor` INT NULL AFTER `deposit_min_minor`,
  ADD COLUMN `allow_pay_at_location` TINYINT(1) NOT NULL DEFAULT 1 AFTER `deposit_max_minor`,
  ADD COLUMN `allow_cash_for_deposit` TINYINT(1) NOT NULL DEFAULT 0 AFTER `allow_pay_at_location`,
  ADD COLUMN `deposit_refundable` TINYINT(1) NOT NULL DEFAULT 1 AFTER `allow_cash_for_deposit`,
  ADD COLUMN `no_show_fee_bps` INT NOT NULL DEFAULT 0 AFTER `late_cancellation_fee_bps`,
  ADD COLUMN `reschedule_fee_minor` INT NOT NULL DEFAULT 0 AFTER `reschedule_deadline_hours`,
  ADD COLUMN `refund_deadline_hours` INT NOT NULL DEFAULT 24 AFTER `cancellation_deadline_hours`;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}customer_favorites` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(64) NOT NULL DEFAULT 'default',
  `external_customer_id` VARCHAR(128) NOT NULL,
  `target_type` ENUM('service', 'staff') NOT NULL,
  `target_id` BIGINT UNSIGNED NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_cust_fav` (`tenant_id`, `external_customer_id`, `target_type`, `target_id`),
  KEY `idx_cust_fav_lookup` (`tenant_id`, `external_customer_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}booking_reviews` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(64) NOT NULL DEFAULT 'default',
  `branch_id` BIGINT UNSIGNED NULL,
  `booking_id` BIGINT UNSIGNED NOT NULL,
  `service_id` BIGINT UNSIGNED NULL,
  `staff_id` BIGINT UNSIGNED NULL,
  `external_customer_id` VARCHAR(128) NOT NULL,
  `customer_name` VARCHAR(160) NULL,
  `rating` TINYINT UNSIGNED NOT NULL,
  `comment` TEXT NULL,
  `status` ENUM('pending', 'published', 'hidden', 'flagged') NOT NULL DEFAULT 'published',
  `admin_reply` TEXT NULL,
  `moderated_by` VARCHAR(128) NULL,
  `moderated_at` DATETIME NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_review_booking_customer` (`tenant_id`, `booking_id`, `external_customer_id`),
  KEY `idx_review_service` (`tenant_id`, `service_id`, `status`),
  KEY `idx_review_staff` (`tenant_id`, `staff_id`, `status`),
  CONSTRAINT `fk_{{PREFIX}}review_booking` FOREIGN KEY (`booking_id`) REFERENCES `{{PREFIX}}bookings` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}payment_webhook_events` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(64) NOT NULL DEFAULT 'default',
  `provider_name` VARCHAR(64) NOT NULL,
  `event_id` VARCHAR(191) NOT NULL,
  `event_type` VARCHAR(128) NULL,
  `payload_hash` CHAR(64) NULL,
  `status` VARCHAR(32) NOT NULL DEFAULT 'processed',
  `processed_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_webhook_event` (`provider_name`, `event_id`),
  KEY `idx_webhook_tenant` (`tenant_id`, `processed_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}integration_events` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(64) NOT NULL DEFAULT 'default',
  `branch_id` BIGINT UNSIGNED NULL,
  `event_name` VARCHAR(96) NOT NULL,
  `entity_type` VARCHAR(64) NOT NULL,
  `entity_id` VARCHAR(128) NOT NULL,
  `idempotency_key` VARCHAR(191) NOT NULL,
  `payload_json` JSON NOT NULL,
  `status` ENUM('pending', 'delivered', 'failed', 'dead_letter') NOT NULL DEFAULT 'pending',
  `attempts` INT NOT NULL DEFAULT 0,
  `max_attempts` INT NOT NULL DEFAULT 5,
  `next_retry_at` DATETIME NULL,
  `delivered_at` DATETIME NULL,
  `last_error` VARCHAR(500) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_integration_event_key` (`tenant_id`, `idempotency_key`),
  KEY `idx_integration_events_pending` (`status`, `next_retry_at`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
