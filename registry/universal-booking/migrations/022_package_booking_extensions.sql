-- Feature: package-booking (optional)
-- Applied when package-booking is enabled, including after a selective install
-- that omitted package tables while shared migration 020 already ran.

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
