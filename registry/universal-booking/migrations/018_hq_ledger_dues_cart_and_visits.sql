-- 018_hq_ledger_dues_cart_and_visits.sql
-- Additive enhancements for multi-location HQ management, visit/item financial allocation,
-- staff category specializations/exclusions, persistent carts, append-only financial ledger,
-- outstanding dues waivers, optional memberships, booking change audits, and granular RBAC.

ALTER TABLE `{{PREFIX}}branches`
  ADD COLUMN `is_headquarters` TINYINT(1) NOT NULL DEFAULT 0 AFTER `is_default`,
  ADD COLUMN `status` VARCHAR(24) NOT NULL DEFAULT 'active' AFTER `is_active`,
  ADD COLUMN `policies_json` JSON NULL AFTER `status`,
  ADD COLUMN `tax_profile_json` JSON NULL AFTER `policies_json`;

ALTER TABLE `{{PREFIX}}service_categories`
  ADD COLUMN `category_code` VARCHAR(48) NULL AFTER `slug`,
  ADD COLUMN `location_scope` VARCHAR(24) NOT NULL DEFAULT 'global' AFTER `preset_key`,
  ADD COLUMN `branch_id` BIGINT UNSIGNED NULL AFTER `location_scope`;

ALTER TABLE `{{PREFIX}}services`
  ADD COLUMN `location_scope` VARCHAR(24) NOT NULL DEFAULT 'global' AFTER `preset_key`,
  ADD COLUMN `branch_id` BIGINT UNSIGNED NULL AFTER `location_scope`,
  ADD COLUMN `pricing_unit` VARCHAR(32) NOT NULL DEFAULT 'service' AFTER `pricing_model`,
  ADD COLUMN `max_concurrent_capacity` INT NOT NULL DEFAULT 1 AFTER `max_capacity`;

ALTER TABLE `{{PREFIX}}bookings`
  ADD COLUMN `communication_channel` VARCHAR(32) NULL AFTER `booking_source`,
  ADD COLUMN `created_by_user_id` VARCHAR(128) NULL AFTER `created_by`,
  ADD COLUMN `queue_status` VARCHAR(24) NULL AFTER `queue_number`,
  ADD COLUMN `refund_status` VARCHAR(32) NOT NULL DEFAULT 'none' AFTER `payment_status`,
  ADD COLUMN `parent_booking_id` BIGINT UNSIGNED NULL AFTER `id`,
  ADD COLUMN `scheduling_mode` VARCHAR(32) NOT NULL DEFAULT 'together' AFTER `service_mode`,
  ADD COLUMN `tip_minor` INT NOT NULL DEFAULT 0 AFTER `fee_minor`,
  ADD COLUMN `outstanding_due_minor` INT NOT NULL DEFAULT 0 AFTER `paid_minor`,
  ADD COLUMN `waived_fee_minor` INT NOT NULL DEFAULT 0 AFTER `cancellation_fee_minor`;

CREATE INDEX `idx_{{PREFIX}}bookings_parent`
  ON `{{PREFIX}}bookings` (`tenant_id`, `parent_booking_id`);

ALTER TABLE `{{PREFIX}}booking_items`
  ADD COLUMN `item_reference` VARCHAR(48) NULL AFTER `id`,
  ADD COLUMN `visit_index` INT NOT NULL DEFAULT 1 AFTER `item_reference`,
  ADD COLUMN `payment_allocation_minor` INT NOT NULL DEFAULT 0 AFTER `line_total_minor`,
  ADD COLUMN `paid_allocation_minor` INT NOT NULL DEFAULT 0 AFTER `payment_allocation_minor`,
  ADD COLUMN `refund_allocation_minor` INT NOT NULL DEFAULT 0 AFTER `paid_allocation_minor`,
  ADD COLUMN `reschedule_count` INT NOT NULL DEFAULT 0 AFTER `status`;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}staff_category_specializations` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `staff_id` BIGINT UNSIGNED NOT NULL,
  `category_id` BIGINT UNSIGNED NOT NULL,
  `proficiency_level` VARCHAR(32) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_{{PREFIX}}staff_cat_spec` (`staff_id`, `category_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}staff_service_exclusions` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `staff_id` BIGINT UNSIGNED NOT NULL,
  `service_id` BIGINT UNSIGNED NOT NULL,
  `reason` VARCHAR(255) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_{{PREFIX}}staff_svc_excl` (`staff_id`, `service_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}booking_carts` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(64) NOT NULL DEFAULT 'default',
  `cart_token` VARCHAR(128) NOT NULL,
  `external_customer_id` VARCHAR(128) NULL,
  `branch_id` BIGINT UNSIGNED NULL,
  `scheduling_mode` VARCHAR(32) NOT NULL DEFAULT 'together',
  `coupon_code` VARCHAR(64) NULL,
  `currency` VARCHAR(8) NOT NULL DEFAULT 'USD',
  `status` VARCHAR(24) NOT NULL DEFAULT 'active',
  `expires_at` DATETIME NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_{{PREFIX}}cart_token` (`tenant_id`, `cart_token`),
  KEY `idx_{{PREFIX}}cart_customer` (`tenant_id`, `external_customer_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}booking_cart_items` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `cart_id` BIGINT UNSIGNED NOT NULL,
  `service_id` BIGINT UNSIGNED NOT NULL,
  `variant_key` VARCHAR(64) NULL,
  `staff_id` BIGINT UNSIGNED NULL,
  `resource_ids_json` JSON NULL,
  `addon_ids_json` JSON NULL,
  `start_at` DATETIME NULL,
  `quantity` INT NOT NULL DEFAULT 1,
  `unit_price_snapshot_minor` INT NOT NULL DEFAULT 0,
  `notes` TEXT NULL,
  `sort_order` INT NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_{{PREFIX}}cart_items_cart` (`cart_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}financial_ledger_entries` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(64) NOT NULL DEFAULT 'default',
  `branch_id` BIGINT UNSIGNED NULL,
  `booking_id` BIGINT UNSIGNED NOT NULL,
  `booking_item_id` BIGINT UNSIGNED NULL,
  `external_customer_id` VARCHAR(128) NULL,
  `customer_email` VARCHAR(191) NULL,
  `entry_type` VARCHAR(40) NOT NULL,
  `direction` VARCHAR(8) NOT NULL DEFAULT 'debit',
  `amount_minor` INT NOT NULL DEFAULT 0,
  `currency` VARCHAR(8) NOT NULL DEFAULT 'USD',
  `payment_method` VARCHAR(32) NULL,
  `reference` VARCHAR(128) NULL,
  `reason` VARCHAR(500) NULL,
  `idempotency_key` VARCHAR(128) NULL,
  `actor_user_id` VARCHAR(128) NULL,
  `actor_role` VARCHAR(40) NULL,
  `metadata_json` JSON NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_{{PREFIX}}ledger_idemp` (`tenant_id`, `idempotency_key`),
  KEY `idx_{{PREFIX}}ledger_booking` (`tenant_id`, `booking_id`),
  KEY `idx_{{PREFIX}}ledger_customer` (`tenant_id`, `customer_email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}customer_dues_waivers` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(64) NOT NULL DEFAULT 'default',
  `branch_id` BIGINT UNSIGNED NULL,
  `booking_id` BIGINT UNSIGNED NOT NULL,
  `customer_email` VARCHAR(191) NULL,
  `waived_amount_minor` INT NOT NULL DEFAULT 0,
  `currency` VARCHAR(8) NOT NULL DEFAULT 'USD',
  `fee_type` VARCHAR(40) NOT NULL DEFAULT 'due_balance',
  `reason` VARCHAR(500) NOT NULL,
  `approved_by` VARCHAR(128) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_{{PREFIX}}waiver_booking` (`tenant_id`, `booking_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}memberships` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(64) NOT NULL DEFAULT 'default',
  `preset_key` VARCHAR(64) NULL,
  `code` VARCHAR(48) NOT NULL,
  `name` VARCHAR(140) NOT NULL,
  `description` TEXT NULL,
  `billing_cycle` VARCHAR(24) NOT NULL DEFAULT 'monthly',
  `price_minor` INT NOT NULL DEFAULT 0,
  `currency` VARCHAR(8) NOT NULL DEFAULT 'USD',
  `credits_per_cycle` INT NOT NULL DEFAULT 0,
  `discount_bps` INT NOT NULL DEFAULT 0,
  `eligible_service_ids_json` JSON NULL,
  `eligible_branch_ids_json` JSON NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_{{PREFIX}}membership_code` (`tenant_id`, `code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}customer_memberships` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(64) NOT NULL DEFAULT 'default',
  `membership_id` BIGINT UNSIGNED NOT NULL,
  `external_customer_id` VARCHAR(128) NULL,
  `customer_email` VARCHAR(191) NOT NULL,
  `status` VARCHAR(24) NOT NULL DEFAULT 'active',
  `credits_remaining` INT NOT NULL DEFAULT 0,
  `current_period_start` DATETIME NULL,
  `current_period_end` DATETIME NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_{{PREFIX}}cust_mem_email` (`tenant_id`, `customer_email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}role_permissions` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(64) NOT NULL DEFAULT 'default',
  `role_key` VARCHAR(48) NOT NULL,
  `permissions_json` JSON NOT NULL,
  `updated_by` VARCHAR(128) NULL,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_{{PREFIX}}role_perm` (`tenant_id`, `role_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}booking_change_history` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(64) NOT NULL DEFAULT 'default',
  `booking_id` BIGINT UNSIGNED NOT NULL,
  `change_type` VARCHAR(40) NOT NULL,
  `before_json` JSON NULL,
  `after_json` JSON NULL,
  `price_delta_minor` INT NOT NULL DEFAULT 0,
  `reason` VARCHAR(500) NULL,
  `actor_user_id` VARCHAR(128) NULL,
  `actor_role` VARCHAR(40) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_{{PREFIX}}change_booking` (`tenant_id`, `booking_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
