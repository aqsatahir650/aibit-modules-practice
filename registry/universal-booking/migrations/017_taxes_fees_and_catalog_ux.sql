-- 017_taxes_fees_and_catalog_ux.sql
-- Additive enhancements for category hierarchy/media, decoupled booking format/delivery,
-- itemized taxes/fees/refunds/queue tracking, and customer directory management.

ALTER TABLE `{{PREFIX}}service_categories`
  ADD COLUMN `parent_id` BIGINT UNSIGNED NULL AFTER `preset_key`,
  ADD COLUMN `image_url` VARCHAR(512) NULL AFTER `description`,
  ADD COLUMN `icon` VARCHAR(80) NULL AFTER `image_url`,
  ADD COLUMN `status` VARCHAR(24) NOT NULL DEFAULT 'active' AFTER `is_active`;

CREATE INDEX `idx_{{PREFIX}}cat_parent`
  ON `{{PREFIX}}service_categories` (`tenant_id`, `parent_id`);

ALTER TABLE `{{PREFIX}}services`
  ADD COLUMN `booking_format` VARCHAR(40) NULL AFTER `booking_mode`,
  ADD COLUMN `delivery_method` VARCHAR(40) NULL AFTER `delivery_type`,
  ADD COLUMN `pricing_model` VARCHAR(40) NOT NULL DEFAULT 'fixed' AFTER `pricing_type`,
  ADD COLUMN `tax_category` VARCHAR(60) NULL AFTER `currency`,
  ADD COLUMN `deposit_override_bps` INT NULL AFTER `tax_category`,
  ADD COLUMN `min_notice_minutes` INT NULL AFTER `buffer_after_minutes`,
  ADD COLUMN `max_advance_days` INT NULL AFTER `min_notice_minutes`,
  ADD COLUMN `online_visible` TINYINT(1) NOT NULL DEFAULT 1 AFTER `status`,
  ADD COLUMN `detailed_description` TEXT NULL AFTER `description`,
  ADD COLUMN `instructions` TEXT NULL AFTER `detailed_description`;

ALTER TABLE `{{PREFIX}}bookings`
  ADD COLUMN `fee_minor` INT NOT NULL DEFAULT 0 AFTER `tax_minor`,
  ADD COLUMN `fee_breakdown_json` JSON NULL AFTER `fee_minor`,
  ADD COLUMN `tax_breakdown_json` JSON NULL AFTER `fee_breakdown_json`,
  ADD COLUMN `cancellation_fee_minor` INT NOT NULL DEFAULT 0 AFTER `paid_minor`,
  ADD COLUMN `refunded_minor` INT NOT NULL DEFAULT 0 AFTER `cancellation_fee_minor`,
  ADD COLUMN `queue_number` VARCHAR(24) NULL AFTER `booking_source`,
  ADD COLUMN `estimated_wait_minutes` INT NULL AFTER `queue_number`,
  ADD COLUMN `is_demo` TINYINT(1) NOT NULL DEFAULT 0 AFTER `internal_notes`;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}customers` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(64) NOT NULL DEFAULT 'default',
  `external_customer_id` VARCHAR(128) NULL,
  `first_name` VARCHAR(100) NOT NULL,
  `last_name` VARCHAR(100) NULL,
  `email` VARCHAR(191) NOT NULL,
  `phone` VARCHAR(60) NULL,
  `notes` TEXT NULL,
  `preferences_json` JSON NULL,
  `is_demo` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_{{PREFIX}}customer_tenant_email` (`tenant_id`, `email`),
  KEY `idx_{{PREFIX}}customer_phone` (`tenant_id`, `phone`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
