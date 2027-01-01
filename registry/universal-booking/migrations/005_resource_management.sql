-- Feature: resource-management (optional)
-- Prerequisite: 001_shared_core.sql, 002_multi_branch.sql, 003_service_management.sql

CREATE TABLE IF NOT EXISTS `{{PREFIX}}resources` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(128) NOT NULL DEFAULT 'default',
  `branch_id` BIGINT UNSIGNED NOT NULL,
  `category` VARCHAR(96) NOT NULL DEFAULT 'room',
  `code` VARCHAR(64) NOT NULL,
  `name` VARCHAR(160) NOT NULL,
  `description` TEXT NULL,
  `sharing_mode` ENUM('exclusive', 'shared', 'capacity') NOT NULL DEFAULT 'exclusive',
  `capacity` INT UNSIGNED NOT NULL DEFAULT 1,
  `operating_hours_json` JSON NULL,
  `status` ENUM('active', 'maintenance', 'inactive') NOT NULL DEFAULT 'active',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_{{PREFIX}}resources_code` (`tenant_id`, `branch_id`, `code`),
  KEY `idx_{{PREFIX}}resources_branch` (`branch_id`, `status`),
  CONSTRAINT `fk_{{PREFIX}}resources_branch` FOREIGN KEY (`branch_id`) REFERENCES `{{PREFIX}}branches` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}service_resources` (
  `service_id` BIGINT UNSIGNED NOT NULL,
  `resource_id` BIGINT UNSIGNED NOT NULL,
  `is_required` TINYINT(1) NOT NULL DEFAULT 1,
  `quantity_required` INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (`service_id`, `resource_id`),
  CONSTRAINT `fk_{{PREFIX}}sr_service` FOREIGN KEY (`service_id`) REFERENCES `{{PREFIX}}services` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_{{PREFIX}}sr_resource` FOREIGN KEY (`resource_id`) REFERENCES `{{PREFIX}}resources` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}availability_blocks` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(128) NOT NULL DEFAULT 'default',
  `branch_id` BIGINT UNSIGNED NOT NULL,
  `target_type` ENUM('branch', 'staff', 'resource') NOT NULL,
  `target_id` BIGINT UNSIGNED NOT NULL,
  `start_at` DATETIME(3) NOT NULL,
  `end_at` DATETIME(3) NOT NULL,
  `reason` VARCHAR(255) NULL,
  `created_by` VARCHAR(128) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_{{PREFIX}}blocks_range` (`tenant_id`, `target_type`, `target_id`, `start_at`, `end_at`),
  CONSTRAINT `fk_{{PREFIX}}blocks_branch` FOREIGN KEY (`branch_id`) REFERENCES `{{PREFIX}}branches` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
