-- Feature: google-calendar (optional)
-- Prerequisite: 001_shared_core.sql, 006_appointment_booking.sql

CREATE TABLE IF NOT EXISTS `{{PREFIX}}calendar_connections` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(128) NOT NULL DEFAULT 'default',
  `staff_id` BIGINT UNSIGNED NULL,
  `branch_id` BIGINT UNSIGNED NULL,
  `provider` ENUM('google') NOT NULL DEFAULT 'google',
  `external_calendar_id` VARCHAR(190) NOT NULL DEFAULT 'primary',
  `sync_direction` ENUM('one_way_push', 'two_way') NOT NULL DEFAULT 'one_way_push',
  `status` ENUM('connected', 'disconnected', 'error') NOT NULL DEFAULT 'connected',
  `last_synced_at` DATETIME(3) NULL,
  `last_error` VARCHAR(500) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_{{PREFIX}}cal_conn` (`tenant_id`, `staff_id`, `branch_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}calendar_event_mappings` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `booking_item_id` BIGINT UNSIGNED NOT NULL,
  `connection_id` BIGINT UNSIGNED NOT NULL,
  `external_event_id` VARCHAR(190) NOT NULL,
  `sync_hash` VARCHAR(64) NOT NULL,
  `sync_status` ENUM('synced', 'pending', 'deleted', 'error') NOT NULL DEFAULT 'synced',
  `last_error` VARCHAR(500) NULL,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_{{PREFIX}}cal_item_conn` (`booking_item_id`, `connection_id`),
  CONSTRAINT `fk_{{PREFIX}}cem_item` FOREIGN KEY (`booking_item_id`) REFERENCES `{{PREFIX}}booking_items` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_{{PREFIX}}cem_conn` FOREIGN KEY (`connection_id`) REFERENCES `{{PREFIX}}calendar_connections` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
