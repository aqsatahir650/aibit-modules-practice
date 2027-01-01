-- Feature: multi-branch (optional; default branch always seeded for single-location mode)
-- Prerequisite: 001_shared_core.sql

CREATE TABLE IF NOT EXISTS `{{PREFIX}}branches` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(128) NOT NULL DEFAULT 'default',
  `code` VARCHAR(64) NOT NULL,
  `name` VARCHAR(160) NOT NULL,
  `timezone` VARCHAR(64) NOT NULL DEFAULT 'UTC',
  `currency` CHAR(3) NOT NULL DEFAULT 'USD',
  `address_line1` VARCHAR(255) NULL,
  `city` VARCHAR(120) NULL,
  `state` VARCHAR(120) NULL,
  `postal_code` VARCHAR(32) NULL,
  `country` VARCHAR(64) NULL,
  `phone` VARCHAR(48) NULL,
  `email` VARCHAR(160) NULL,
  `capacity_limit` INT UNSIGNED NULL,
  `is_default` TINYINT(1) NOT NULL DEFAULT 0,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_{{PREFIX}}branches_code` (`tenant_id`, `code`),
  KEY `idx_{{PREFIX}}branches_active` (`tenant_id`, `is_active`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}branch_operating_hours` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `branch_id` BIGINT UNSIGNED NOT NULL,
  `day_of_week` TINYINT UNSIGNED NOT NULL COMMENT '0=Sunday .. 6=Saturday',
  `open_time` TIME NOT NULL,
  `close_time` TIME NOT NULL,
  `is_overnight` TINYINT(1) NOT NULL DEFAULT 0,
  `is_closed` TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_{{PREFIX}}branch_hours_day` (`branch_id`, `day_of_week`),
  CONSTRAINT `fk_{{PREFIX}}branch_hours_branch` FOREIGN KEY (`branch_id`) REFERENCES `{{PREFIX}}branches` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}holidays` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(128) NOT NULL DEFAULT 'default',
  `branch_id` BIGINT UNSIGNED NULL,
  `holiday_date` DATE NOT NULL,
  `name` VARCHAR(160) NOT NULL,
  `is_closed` TINYINT(1) NOT NULL DEFAULT 1,
  `custom_open_time` TIME NULL,
  `custom_close_time` TIME NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_{{PREFIX}}holidays_lookup` (`tenant_id`, `branch_id`, `holiday_date`),
  CONSTRAINT `fk_{{PREFIX}}holidays_branch` FOREIGN KEY (`branch_id`) REFERENCES `{{PREFIX}}branches` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
