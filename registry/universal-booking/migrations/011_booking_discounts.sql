-- Feature: booking-discounts (optional)
-- Prerequisite: 001_shared_core.sql, 006_appointment_booking.sql

CREATE TABLE IF NOT EXISTS `{{PREFIX}}coupons` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(128) NOT NULL DEFAULT 'default',
  `code` VARCHAR(64) NOT NULL,
  `description` VARCHAR(255) NULL,
  `discount_type` ENUM('percentage', 'fixed') NOT NULL DEFAULT 'percentage',
  `discount_value` BIGINT NOT NULL,
  `currency` CHAR(3) NULL,
  `min_subtotal_minor` BIGINT NOT NULL DEFAULT 0,
  `max_discount_minor` BIGINT NULL,
  `max_redemptions` INT UNSIGNED NULL,
  `redeemed_count` INT UNSIGNED NOT NULL DEFAULT 0,
  `valid_from` DATETIME(3) NULL,
  `valid_to` DATETIME(3) NULL,
  `eligible_services_json` JSON NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_{{PREFIX}}coupons_code` (`tenant_id`, `code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}pricing_rules` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(128) NOT NULL DEFAULT 'default',
  `branch_id` BIGINT UNSIGNED NULL,
  `service_id` BIGINT UNSIGNED NULL,
  `name` VARCHAR(160) NOT NULL,
  `rule_type` ENUM('time_of_day', 'day_of_week', 'date_range', 'group_tier') NOT NULL,
  `condition_json` JSON NOT NULL,
  `adjustment_type` ENUM('percentage', 'fixed') NOT NULL,
  `adjustment_value` BIGINT NOT NULL COMMENT 'Positive for surcharge, negative for discount',
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  KEY `idx_{{PREFIX}}pricing_rules` (`tenant_id`, `is_active`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
