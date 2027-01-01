-- Feature: package-booking (optional)
-- Prerequisite: 001_shared_core.sql, 003_service_management.sql

CREATE TABLE IF NOT EXISTS `{{PREFIX}}packages` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(128) NOT NULL DEFAULT 'default',
  `code` VARCHAR(64) NOT NULL,
  `name` VARCHAR(160) NOT NULL,
  `description` TEXT NULL,
  `total_credits` INT UNSIGNED NOT NULL,
  `price_minor` BIGINT NOT NULL DEFAULT 0,
  `currency` CHAR(3) NOT NULL DEFAULT 'USD',
  `validity_days` INT UNSIGNED NULL,
  `eligible_branches_json` JSON NULL,
  `eligible_staff_json` JSON NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_{{PREFIX}}packages_code` (`tenant_id`, `code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}package_services` (
  `package_id` BIGINT UNSIGNED NOT NULL,
  `service_id` BIGINT UNSIGNED NOT NULL,
  `credits_per_booking` INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (`package_id`, `service_id`),
  CONSTRAINT `fk_{{PREFIX}}ps_package` FOREIGN KEY (`package_id`) REFERENCES `{{PREFIX}}packages` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_{{PREFIX}}ps_service` FOREIGN KEY (`service_id`) REFERENCES `{{PREFIX}}services` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}customer_packages` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(128) NOT NULL DEFAULT 'default',
  `package_id` BIGINT UNSIGNED NOT NULL,
  `external_customer_id` VARCHAR(128) NOT NULL,
  `total_credits` INT UNSIGNED NOT NULL,
  `used_credits` INT UNSIGNED NOT NULL DEFAULT 0,
  `reserved_credits` INT UNSIGNED NOT NULL DEFAULT 0,
  `expires_at` DATETIME(3) NULL,
  `status` ENUM('active', 'exhausted', 'expired', 'cancelled') NOT NULL DEFAULT 'active',
  `purchased_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_{{PREFIX}}cust_pkg_owner` (`tenant_id`, `external_customer_id`, `status`),
  CONSTRAINT `fk_{{PREFIX}}cp_package` FOREIGN KEY (`package_id`) REFERENCES `{{PREFIX}}packages` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}package_credit_ledger` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `customer_package_id` BIGINT UNSIGNED NOT NULL,
  `booking_id` BIGINT UNSIGNED NULL,
  `delta_credits` INT NOT NULL,
  `action` ENUM('purchase', 'reserve', 'redeem', 'restore', 'expire', 'adjust') NOT NULL,
  `note` VARCHAR(255) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_{{PREFIX}}pcl_cp` (`customer_package_id`, `created_at`),
  CONSTRAINT `fk_{{PREFIX}}pcl_cp` FOREIGN KEY (`customer_package_id`) REFERENCES `{{PREFIX}}customer_packages` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
