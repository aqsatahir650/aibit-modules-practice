-- Feature: shared-core (required)
-- Description: Core settings, booking policies, custom field schemas, audit logs, and migration tracking

CREATE TABLE IF NOT EXISTS `{{PREFIX}}schema_migrations` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `version` VARCHAR(64) NOT NULL,
  `feature_id` VARCHAR(64) NOT NULL,
  `checksum` VARCHAR(64) NOT NULL,
  `applied_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_{{PREFIX}}migrations_version` (`version`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}settings` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(128) NOT NULL DEFAULT 'default',
  `setting_key` VARCHAR(128) NOT NULL,
  `setting_value` JSON NOT NULL,
  `is_public` TINYINT(1) NOT NULL DEFAULT 0,
  `updated_by` VARCHAR(128) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_{{PREFIX}}settings_tenant_key` (`tenant_id`, `setting_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}policies` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(128) NOT NULL DEFAULT 'default',
  `branch_id` BIGINT UNSIGNED NULL,
  `service_id` BIGINT UNSIGNED NULL,
  `name` VARCHAR(160) NOT NULL,
  `auto_confirm` TINYINT(1) NOT NULL DEFAULT 1,
  `min_notice_minutes` INT UNSIGNED NOT NULL DEFAULT 60,
  `max_advance_days` INT UNSIGNED NOT NULL DEFAULT 90,
  `slot_interval_minutes` INT UNSIGNED NOT NULL DEFAULT 15,
  `hold_ttl_seconds` INT UNSIGNED NOT NULL DEFAULT 600,
  `allow_reschedule` TINYINT(1) NOT NULL DEFAULT 1,
  `reschedule_deadline_hours` INT UNSIGNED NOT NULL DEFAULT 12,
  `max_reschedules` INT UNSIGNED NOT NULL DEFAULT 3,
  `allow_cancellation` TINYINT(1) NOT NULL DEFAULT 1,
  `cancellation_deadline_hours` INT UNSIGNED NOT NULL DEFAULT 24,
  `late_cancellation_fee_bps` INT UNSIGNED NOT NULL DEFAULT 0,
  `require_cancel_approval` TINYINT(1) NOT NULL DEFAULT 0,
  `restore_package_credit_on_cancel` TINYINT(1) NOT NULL DEFAULT 1,
  `allow_simultaneous_multi_service` TINYINT(1) NOT NULL DEFAULT 0,
  `deposit_bps` INT UNSIGNED NOT NULL DEFAULT 0,
  `tax_bps` INT UNSIGNED NOT NULL DEFAULT 0,
  `reminder_intervals_json` JSON NULL,
  `is_default` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_{{PREFIX}}policies_tenant` (`tenant_id`, `branch_id`, `service_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}custom_field_definitions` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(128) NOT NULL DEFAULT 'default',
  `field_key` VARCHAR(64) NOT NULL,
  `label` VARCHAR(160) NOT NULL,
  `field_type` ENUM('text', 'textarea', 'number', 'email', 'phone', 'date', 'select', 'checkbox') NOT NULL DEFAULT 'text',
  `options_json` JSON NULL,
  `validation_json` JSON NULL,
  `is_required` TINYINT(1) NOT NULL DEFAULT 0,
  `is_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `is_system` TINYINT(1) NOT NULL DEFAULT 0,
  `sort_order` INT NOT NULL DEFAULT 0,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_{{PREFIX}}custom_fields_key` (`tenant_id`, `field_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}audit_logs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(128) NOT NULL DEFAULT 'default',
  `branch_id` BIGINT UNSIGNED NULL,
  `actor_user_id` VARCHAR(128) NULL,
  `actor_role` VARCHAR(64) NULL,
  `action` VARCHAR(128) NOT NULL,
  `entity_type` VARCHAR(64) NOT NULL,
  `entity_id` VARCHAR(128) NOT NULL,
  `before_json` JSON NULL,
  `after_json` JSON NULL,
  `ip_address` VARCHAR(64) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_{{PREFIX}}audit_tenant_entity` (`tenant_id`, `entity_type`, `entity_id`),
  KEY `idx_{{PREFIX}}audit_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
