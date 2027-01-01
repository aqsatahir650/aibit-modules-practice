-- Feature: service-management (required)
-- Prerequisite: 001_shared_core.sql, 002_multi_branch.sql

CREATE TABLE IF NOT EXISTS `{{PREFIX}}service_categories` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(128) NOT NULL DEFAULT 'default',
  `slug` VARCHAR(96) NOT NULL,
  `name` VARCHAR(160) NOT NULL,
  `description` TEXT NULL,
  `sort_order` INT NOT NULL DEFAULT 0,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_{{PREFIX}}categories_slug` (`tenant_id`, `slug`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}services` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(128) NOT NULL DEFAULT 'default',
  `category_id` BIGINT UNSIGNED NULL,
  `code` VARCHAR(64) NOT NULL,
  `name` VARCHAR(180) NOT NULL,
  `description` TEXT NULL,
  `image_url` VARCHAR(512) NULL,
  `booking_mode` ENUM('appointment', 'staff', 'resource', 'group', 'overnight', 'consultation') NOT NULL DEFAULT 'appointment',
  `delivery_type` ENUM('physical', 'online', 'hybrid') NOT NULL DEFAULT 'physical',
  `pricing_type` ENUM('fixed', 'configurable', 'per_person', 'per_night') NOT NULL DEFAULT 'fixed',
  `price_minor` BIGINT NOT NULL DEFAULT 0,
  `currency` CHAR(3) NOT NULL DEFAULT 'USD',
  `duration_minutes` INT UNSIGNED NOT NULL DEFAULT 60,
  `prep_minutes` INT UNSIGNED NOT NULL DEFAULT 0,
  `cleanup_minutes` INT UNSIGNED NOT NULL DEFAULT 0,
  `buffer_before_minutes` INT UNSIGNED NOT NULL DEFAULT 0,
  `buffer_after_minutes` INT UNSIGNED NOT NULL DEFAULT 0,
  `min_capacity` INT UNSIGNED NOT NULL DEFAULT 1,
  `max_capacity` INT UNSIGNED NOT NULL DEFAULT 1,
  `requires_staff` TINYINT(1) NOT NULL DEFAULT 1,
  `requires_resource` TINYINT(1) NOT NULL DEFAULT 0,
  `policy_id` BIGINT UNSIGNED NULL,
  `status` ENUM('active', 'inactive', 'archived') NOT NULL DEFAULT 'active',
  `sort_order` INT NOT NULL DEFAULT 0,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_{{PREFIX}}services_code` (`tenant_id`, `code`),
  KEY `idx_{{PREFIX}}services_status` (`tenant_id`, `status`, `category_id`),
  CONSTRAINT `fk_{{PREFIX}}services_category` FOREIGN KEY (`category_id`) REFERENCES `{{PREFIX}}service_categories` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_{{PREFIX}}services_policy` FOREIGN KEY (`policy_id`) REFERENCES `{{PREFIX}}policies` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}service_addons` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `service_id` BIGINT UNSIGNED NOT NULL,
  `name` VARCHAR(160) NOT NULL,
  `description` VARCHAR(500) NULL,
  `price_minor` BIGINT NOT NULL DEFAULT 0,
  `currency` CHAR(3) NOT NULL DEFAULT 'USD',
  `extra_duration_minutes` INT UNSIGNED NOT NULL DEFAULT 0,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  KEY `idx_{{PREFIX}}addons_service` (`service_id`, `is_active`),
  CONSTRAINT `fk_{{PREFIX}}addons_service` FOREIGN KEY (`service_id`) REFERENCES `{{PREFIX}}services` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}service_branch_availability` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `service_id` BIGINT UNSIGNED NOT NULL,
  `branch_id` BIGINT UNSIGNED NOT NULL,
  `override_price_minor` BIGINT NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_{{PREFIX}}service_branch` (`service_id`, `branch_id`),
  CONSTRAINT `fk_{{PREFIX}}sba_service` FOREIGN KEY (`service_id`) REFERENCES `{{PREFIX}}services` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_{{PREFIX}}sba_branch` FOREIGN KEY (`branch_id`) REFERENCES `{{PREFIX}}branches` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
