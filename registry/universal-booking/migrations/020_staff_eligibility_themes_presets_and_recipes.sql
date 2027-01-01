-- Migration 020: Staff Eligibility, Theme Versioning, Package Visit Items, and Optional Inventory External Refs
-- Strictly additive & idempotent for MySQL 8+ (InnoDB). Zero inventory product/stock tables are created here.

-- 1. Staff Category Specializations (supports multi-category inheritance & explicit auto-inherit toggle)
CREATE TABLE IF NOT EXISTS `{{PREFIX}}staff_category_specializations` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `staff_id` BIGINT UNSIGNED NOT NULL,
  `category_id` BIGINT UNSIGNED NOT NULL,
  `branch_id` BIGINT UNSIGNED NULL,
  `auto_inherit_new_services` TINYINT(1) NOT NULL DEFAULT 1,
  `assigned_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_staff_cat_branch` (`staff_id`, `category_id`, `branch_id`),
  KEY `idx_scs_category` (`category_id`),
  CONSTRAINT `fk_{{PREFIX}}scs_staff` FOREIGN KEY (`staff_id`) REFERENCES `{{PREFIX}}staff_profiles`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_{{PREFIX}}scs_category` FOREIGN KEY (`category_id`) REFERENCES `{{PREFIX}}service_categories`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Staff Service Exclusions (explicitly blocks individual services even when category is inherited)
CREATE TABLE IF NOT EXISTS `{{PREFIX}}staff_service_exclusions` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `staff_id` BIGINT UNSIGNED NOT NULL,
  `service_id` BIGINT UNSIGNED NOT NULL,
  `branch_id` BIGINT UNSIGNED NULL,
  `reason` VARCHAR(240) NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_staff_svc_excl_branch` (`staff_id`, `service_id`, `branch_id`),
  KEY `idx_sse_service` (`service_id`),
  CONSTRAINT `fk_{{PREFIX}}sse_staff` FOREIGN KEY (`staff_id`) REFERENCES `{{PREFIX}}staff_profiles`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_{{PREFIX}}sse_service` FOREIGN KEY (`service_id`) REFERENCES `{{PREFIX}}services`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Staff profile visibility & experience metadata (safe additive columns)
SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '{{PREFIX}}staff_profiles' AND COLUMN_NAME = 'customer_visible'
);
SET @sql := IF(@col_exists = 0,
  'ALTER TABLE `{{PREFIX}}staff_profiles` ADD COLUMN `customer_visible` TINYINT(1) NOT NULL DEFAULT 1 AFTER `is_active`',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '{{PREFIX}}staff_profiles' AND COLUMN_NAME = 'experience_years'
);
SET @sql := IF(@col_exists = 0,
  'ALTER TABLE `{{PREFIX}}staff_profiles` ADD COLUMN `experience_years` INT NULL AFTER `customer_visible`',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 4. Custom Presets status, base preset & catalog initialization metadata
SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '{{PREFIX}}business_presets' AND COLUMN_NAME = 'status'
);
SET @sql := IF(@col_exists = 0,
  'ALTER TABLE `{{PREFIX}}business_presets` ADD COLUMN `status` ENUM(''draft'', ''active'', ''archived'') NOT NULL DEFAULT ''active'' AFTER `is_custom`',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 5. Validated Themes & Version History (persisted independently from industry presets)
CREATE TABLE IF NOT EXISTS `{{PREFIX}}themes` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(64) NOT NULL DEFAULT 'default',
  `branch_id` BIGINT UNSIGNED NULL,
  `scope` ENUM('global', 'customer_booking', 'customer_portal', 'admin', 'staff') NOT NULL DEFAULT 'global',
  `name` VARCHAR(120) NOT NULL,
  `tokens_json` JSON NOT NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `version` INT NOT NULL DEFAULT 1,
  `updated_by` VARCHAR(128) NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_theme_tenant_scope_branch` (`tenant_id`, `scope`, `branch_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}theme_versions` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `theme_id` BIGINT UNSIGNED NOT NULL,
  `tenant_id` VARCHAR(64) NOT NULL DEFAULT 'default',
  `version` INT NOT NULL,
  `name` VARCHAR(120) NOT NULL,
  `tokens_json` JSON NOT NULL,
  `saved_by` VARCHAR(128) NULL,
  `note` VARCHAR(240) NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_theme_ver_theme` (`theme_id`, `version`),
  CONSTRAINT `fk_{{PREFIX}}tv_theme` FOREIGN KEY (`theme_id`) REFERENCES `{{PREFIX}}themes`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Multi-Day & Multi-Service Package Visit Allocation Items & Package Metadata
-- Shared migration 020 stays installed when package-booking is disabled.
-- Skip package alterations when the optional packages table was omitted.
SET @packages_exist := (
  SELECT COUNT(*) FROM information_schema.TABLES
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '{{PREFIX}}packages'
);
SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '{{PREFIX}}packages' AND COLUMN_NAME = 'package_type'
);
SET @sql := IF(@packages_exist = 0 OR @col_exists > 0,
  'SELECT 1',
  'ALTER TABLE `{{PREFIX}}packages` ADD COLUMN `package_type` ENUM(''single_offer'', ''multi_bundle'', ''single_day'', ''multi_day'', ''credit_bundle'') NOT NULL DEFAULT ''credit_bundle'' AFTER `description`'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '{{PREFIX}}packages' AND COLUMN_NAME = 'policy_overrides_json'
);
SET @sql := IF(@packages_exist = 0 OR @col_exists > 0,
  'SELECT 1',
  'ALTER TABLE `{{PREFIX}}packages` ADD COLUMN `policy_overrides_json` JSON NULL AFTER `eligible_staff_json`'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '{{PREFIX}}packages' AND COLUMN_NAME = 'payment_methods_json'
);
SET @sql := IF(@packages_exist = 0 OR @col_exists > 0,
  'SELECT 1',
  'ALTER TABLE `{{PREFIX}}packages` ADD COLUMN `payment_methods_json` JSON NULL AFTER `policy_overrides_json`'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = '{{PREFIX}}packages' AND COLUMN_NAME = 'redemption_limit_per_visit'
);
SET @sql := IF(@packages_exist = 0 OR @col_exists > 0,
  'SELECT 1',
  'ALTER TABLE `{{PREFIX}}packages` ADD COLUMN `redemption_limit_per_visit` INT UNSIGNED NULL AFTER `validity_days`'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql := IF(@packages_exist = 0,
  'SELECT 1',
  'CREATE TABLE IF NOT EXISTS `{{PREFIX}}package_items` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `package_id` BIGINT UNSIGNED NOT NULL,
  `service_id` BIGINT UNSIGNED NOT NULL,
  `variant_key` VARCHAR(80) NULL,
  `day_number` INT NOT NULL DEFAULT 1,
  `visit_label` VARCHAR(120) NULL,
  `quantity` INT NOT NULL DEFAULT 1,
  `allocation_bps` INT NOT NULL DEFAULT 0,
  `sort_order` INT NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_pkg_items_pkg` (`package_id`, `day_number`, `sort_order`),
  CONSTRAINT `fk_{{PREFIX}}pi_package` FOREIGN KEY (`package_id`) REFERENCES `{{PREFIX}}packages`(`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_{{PREFIX}}pi_service` FOREIGN KEY (`service_id`) REFERENCES `{{PREFIX}}services`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 7. External Inventory Material Consumption References ONLY (zero inventory tables inside Booking)
CREATE TABLE IF NOT EXISTS `{{PREFIX}}booking_item_material_refs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(64) NOT NULL DEFAULT 'default',
  `booking_item_id` BIGINT UNSIGNED NOT NULL,
  `idempotency_key` VARCHAR(160) NOT NULL,
  `external_reservation_id` VARCHAR(160) NULL,
  `external_consumption_id` VARCHAR(160) NULL,
  `status` ENUM('pending', 'reserved', 'consumed', 'failed', 'reversed') NOT NULL DEFAULT 'pending',
  `materials_json` JSON NULL,
  `last_error` VARCHAR(400) NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_bimr_idem` (`tenant_id`, `idempotency_key`),
  KEY `idx_bimr_item` (`booking_item_id`),
  CONSTRAINT `fk_{{PREFIX}}bimr_item` FOREIGN KEY (`booking_item_id`) REFERENCES `{{PREFIX}}booking_items`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
