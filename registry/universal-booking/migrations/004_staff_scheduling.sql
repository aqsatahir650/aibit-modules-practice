-- Feature: staff-scheduling (optional)
-- Prerequisite: 001_shared_core.sql, 002_multi_branch.sql, 003_service_management.sql

CREATE TABLE IF NOT EXISTS `{{PREFIX}}staff_profiles` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(128) NOT NULL DEFAULT 'default',
  `external_user_id` VARCHAR(128) NULL COMMENT 'Stable identifier from host auth module',
  `display_name` VARCHAR(160) NOT NULL,
  `title` VARCHAR(160) NULL,
  `email` VARCHAR(160) NULL,
  `phone` VARCHAR(48) NULL,
  `avatar_url` VARCHAR(512) NULL,
  `bio` TEXT NULL,
  `skills_json` JSON NULL,
  `max_daily_appointments` INT UNSIGNED NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_{{PREFIX}}staff_ext_user` (`tenant_id`, `external_user_id`),
  KEY `idx_{{PREFIX}}staff_active` (`tenant_id`, `is_active`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}staff_branches` (
  `staff_id` BIGINT UNSIGNED NOT NULL,
  `branch_id` BIGINT UNSIGNED NOT NULL,
  `is_primary` TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (`staff_id`, `branch_id`),
  CONSTRAINT `fk_{{PREFIX}}sb_staff` FOREIGN KEY (`staff_id`) REFERENCES `{{PREFIX}}staff_profiles` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_{{PREFIX}}sb_branch` FOREIGN KEY (`branch_id`) REFERENCES `{{PREFIX}}branches` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}staff_services` (
  `staff_id` BIGINT UNSIGNED NOT NULL,
  `service_id` BIGINT UNSIGNED NOT NULL,
  `custom_price_minor` BIGINT NULL,
  `custom_duration_minutes` INT UNSIGNED NULL,
  PRIMARY KEY (`staff_id`, `service_id`),
  CONSTRAINT `fk_{{PREFIX}}ss_staff` FOREIGN KEY (`staff_id`) REFERENCES `{{PREFIX}}staff_profiles` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_{{PREFIX}}ss_service` FOREIGN KEY (`service_id`) REFERENCES `{{PREFIX}}services` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}staff_shifts` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `staff_id` BIGINT UNSIGNED NOT NULL,
  `branch_id` BIGINT UNSIGNED NOT NULL,
  `day_of_week` TINYINT UNSIGNED NOT NULL COMMENT '0=Sun..6=Sat',
  `start_time` TIME NOT NULL,
  `end_time` TIME NOT NULL,
  `is_overnight` TINYINT(1) NOT NULL DEFAULT 0,
  `effective_from` DATE NULL,
  `effective_to` DATE NULL,
  PRIMARY KEY (`id`),
  KEY `idx_{{PREFIX}}shifts_lookup` (`staff_id`, `branch_id`, `day_of_week`),
  CONSTRAINT `fk_{{PREFIX}}shifts_staff` FOREIGN KEY (`staff_id`) REFERENCES `{{PREFIX}}staff_profiles` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_{{PREFIX}}shifts_branch` FOREIGN KEY (`branch_id`) REFERENCES `{{PREFIX}}branches` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}staff_breaks` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `staff_id` BIGINT UNSIGNED NOT NULL,
  `day_of_week` TINYINT UNSIGNED NULL COMMENT 'NULL means all working days',
  `specific_date` DATE NULL,
  `start_time` TIME NOT NULL,
  `end_time` TIME NOT NULL,
  `label` VARCHAR(120) NULL,
  PRIMARY KEY (`id`),
  KEY `idx_{{PREFIX}}breaks_staff` (`staff_id`, `day_of_week`, `specific_date`),
  CONSTRAINT `fk_{{PREFIX}}breaks_staff` FOREIGN KEY (`staff_id`) REFERENCES `{{PREFIX}}staff_profiles` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}staff_time_off` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `staff_id` BIGINT UNSIGNED NOT NULL,
  `branch_id` BIGINT UNSIGNED NULL,
  `start_date` DATE NOT NULL,
  `end_date` DATE NOT NULL,
  `start_time` TIME NULL,
  `end_time` TIME NULL,
  `reason` VARCHAR(255) NULL,
  `status` ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'approved',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_{{PREFIX}}time_off_lookup` (`staff_id`, `status`, `start_date`, `end_date`),
  CONSTRAINT `fk_{{PREFIX}}time_off_staff` FOREIGN KEY (`staff_id`) REFERENCES `{{PREFIX}}staff_profiles` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
