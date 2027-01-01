-- Feature: waiting-list (optional)
-- Prerequisite: 002_multi_branch.sql, 003_service_management.sql

CREATE TABLE IF NOT EXISTS `{{PREFIX}}waitlist_entries` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(128) NOT NULL DEFAULT 'default',
  `branch_id` BIGINT UNSIGNED NOT NULL,
  `service_id` BIGINT UNSIGNED NOT NULL,
  `staff_id` BIGINT UNSIGNED NULL,
  `resource_id` BIGINT UNSIGNED NULL,
  `group_session_id` BIGINT UNSIGNED NULL,
  `external_customer_id` VARCHAR(128) NULL,
  `customer_name` VARCHAR(160) NOT NULL,
  `customer_email` VARCHAR(190) NOT NULL,
  `customer_phone` VARCHAR(48) NULL,
  `desired_date` DATE NOT NULL,
  `time_window_start` TIME NULL,
  `time_window_end` TIME NULL,
  `party_size` INT UNSIGNED NOT NULL DEFAULT 1,
  `position_order` INT UNSIGNED NOT NULL DEFAULT 1,
  `status` ENUM('waiting', 'notified', 'claimed', 'expired', 'cancelled') NOT NULL DEFAULT 'waiting',
  `claim_token` VARCHAR(96) NULL,
  `claim_expires_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_{{PREFIX}}wl_lookup` (`tenant_id`, `branch_id`, `service_id`, `desired_date`, `status`, `position_order`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
