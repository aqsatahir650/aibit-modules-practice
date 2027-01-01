-- Feature: group-bookings (optional)
-- Prerequisite: 002_multi_branch.sql, 003_service_management.sql

CREATE TABLE IF NOT EXISTS `{{PREFIX}}group_sessions` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(128) NOT NULL DEFAULT 'default',
  `branch_id` BIGINT UNSIGNED NOT NULL,
  `service_id` BIGINT UNSIGNED NOT NULL,
  `staff_id` BIGINT UNSIGNED NULL,
  `resource_id` BIGINT UNSIGNED NULL,
  `title` VARCHAR(180) NOT NULL,
  `start_at` DATETIME(3) NOT NULL,
  `end_at` DATETIME(3) NOT NULL,
  `max_capacity` INT UNSIGNED NOT NULL,
  `min_attendance` INT UNSIGNED NOT NULL DEFAULT 1,
  `booked_seats` INT UNSIGNED NOT NULL DEFAULT 0,
  `price_minor` BIGINT NULL,
  `status` ENUM('scheduled', 'cancelled', 'completed') NOT NULL DEFAULT 'scheduled',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_{{PREFIX}}gs_branch_range` (`branch_id`, `status`, `start_at`, `end_at`),
  CONSTRAINT `fk_{{PREFIX}}gs_branch` FOREIGN KEY (`branch_id`) REFERENCES `{{PREFIX}}branches` (`id`),
  CONSTRAINT `fk_{{PREFIX}}gs_service` FOREIGN KEY (`service_id`) REFERENCES `{{PREFIX}}services` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}group_participants` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `group_session_id` BIGINT UNSIGNED NOT NULL,
  `booking_id` BIGINT UNSIGNED NOT NULL,
  `external_customer_id` VARCHAR(128) NULL,
  `participant_name` VARCHAR(160) NOT NULL,
  `seats` INT UNSIGNED NOT NULL DEFAULT 1,
  `attendance_status` ENUM('registered', 'checked_in', 'attended', 'no_show', 'cancelled') NOT NULL DEFAULT 'registered',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_{{PREFIX}}gp_session` (`group_session_id`, `attendance_status`),
  CONSTRAINT `fk_{{PREFIX}}gp_session` FOREIGN KEY (`group_session_id`) REFERENCES `{{PREFIX}}group_sessions` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
