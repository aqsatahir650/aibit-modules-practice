-- Migration 021: Branch-specific setting overrides with HQ defaults.
-- Additive and idempotent. Existing HQ settings, policies, themes, bookings,
-- and financial records are preserved. Branch rows inherit HQ values until
-- an override is saved, and deleting an override restores the HQ default.

CREATE TABLE IF NOT EXISTS `{{PREFIX}}branch_settings` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(128) NOT NULL DEFAULT 'default',
  `branch_id` BIGINT UNSIGNED NOT NULL,
  `setting_key` VARCHAR(128) NOT NULL,
  `setting_value` JSON NOT NULL,
  `is_public` TINYINT(1) NOT NULL DEFAULT 1,
  `updated_by` VARCHAR(128) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_{{PREFIX}}branch_settings_scope` (`tenant_id`, `branch_id`, `setting_key`),
  KEY `idx_{{PREFIX}}branch_settings_branch` (`tenant_id`, `branch_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
