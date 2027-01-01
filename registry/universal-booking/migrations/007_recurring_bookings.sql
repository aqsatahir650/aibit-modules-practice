-- Feature: recurring-bookings (optional)
-- Prerequisite: 006_appointment_booking.sql

CREATE TABLE IF NOT EXISTS `{{PREFIX}}recurrence_rules` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(128) NOT NULL DEFAULT 'default',
  `branch_id` BIGINT UNSIGNED NOT NULL,
  `external_customer_id` VARCHAR(128) NULL,
  `frequency` ENUM('daily', 'weekly', 'weekdays', 'monthly', 'custom') NOT NULL,
  `interval_value` INT UNSIGNED NOT NULL DEFAULT 1,
  `weekdays_json` JSON NULL,
  `start_date` DATE NOT NULL,
  `end_date` DATE NULL,
  `max_occurrences` INT UNSIGNED NOT NULL DEFAULT 12,
  `status` ENUM('active', 'paused', 'cancelled', 'completed') NOT NULL DEFAULT 'active',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_{{PREFIX}}recurrence_customer` (`tenant_id`, `external_customer_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}recurrence_occurrences` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `recurrence_rule_id` BIGINT UNSIGNED NOT NULL,
  `occurrence_index` INT UNSIGNED NOT NULL,
  `booking_id` BIGINT UNSIGNED NULL,
  `scheduled_start_at` DATETIME(3) NOT NULL,
  `scheduled_end_at` DATETIME(3) NOT NULL,
  `status` ENUM('scheduled', 'skipped', 'conflict', 'cancelled') NOT NULL DEFAULT 'scheduled',
  `conflict_reason` VARCHAR(255) NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_{{PREFIX}}occ_rule_idx` (`recurrence_rule_id`, `occurrence_index`),
  KEY `idx_{{PREFIX}}occ_booking` (`booking_id`),
  CONSTRAINT `fk_{{PREFIX}}occ_rule` FOREIGN KEY (`recurrence_rule_id`) REFERENCES `{{PREFIX}}recurrence_rules` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_{{PREFIX}}occ_booking` FOREIGN KEY (`booking_id`) REFERENCES `{{PREFIX}}bookings` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
