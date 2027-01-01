-- Feature: booking-reminders (optional)
-- Prerequisite: 001_shared_core.sql, 006_appointment_booking.sql

CREATE TABLE IF NOT EXISTS `{{PREFIX}}notification_templates` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(128) NOT NULL DEFAULT 'default',
  `event_key` VARCHAR(64) NOT NULL,
  `channel` ENUM('email', 'in_app', 'web_push') NOT NULL DEFAULT 'email',
  `subject` VARCHAR(255) NOT NULL,
  `body_template` TEXT NOT NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_{{PREFIX}}notif_tpl` (`tenant_id`, `event_key`, `channel`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}notification_outbox` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(128) NOT NULL DEFAULT 'default',
  `booking_id` BIGINT UNSIGNED NULL,
  `event_key` VARCHAR(64) NOT NULL,
  `channel` ENUM('email', 'in_app', 'web_push') NOT NULL DEFAULT 'email',
  `recipient` VARCHAR(190) NOT NULL,
  `dedupe_key` VARCHAR(160) NOT NULL,
  `payload_json` JSON NOT NULL,
  `status` ENUM('pending', 'processing', 'sent', 'failed', 'dead_letter') NOT NULL DEFAULT 'pending',
  `attempts` INT UNSIGNED NOT NULL DEFAULT 0,
  `max_attempts` INT UNSIGNED NOT NULL DEFAULT 5,
  `scheduled_for` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `next_retry_at` DATETIME(3) NULL,
  `sent_at` DATETIME(3) NULL,
  `last_error` VARCHAR(500) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_{{PREFIX}}outbox_dedupe` (`dedupe_key`),
  KEY `idx_{{PREFIX}}outbox_poll` (`status`, `scheduled_for`, `next_retry_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
