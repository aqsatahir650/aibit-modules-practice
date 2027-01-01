-- Migration 016: Preset Catalog Scoping & Reservation Unit Metadata (Additive)
-- Strictly additive. Migrations 001..015 remain untouched.

ALTER TABLE `{{PREFIX}}service_categories`
  ADD COLUMN `preset_key` VARCHAR(80) NULL AFTER `tenant_id`,
  ADD INDEX `idx_cat_preset` (`tenant_id`, `preset_key`);

ALTER TABLE `{{PREFIX}}services`
  ADD COLUMN `preset_key` VARCHAR(80) NULL AFTER `tenant_id`,
  ADD COLUMN `reservation_unit` VARCHAR(40) NOT NULL DEFAULT 'appointment' AFTER `booking_mode`,
  ADD INDEX `idx_svc_preset` (`tenant_id`, `preset_key`);

ALTER TABLE `{{PREFIX}}resources`
  ADD COLUMN `preset_key` VARCHAR(80) NULL AFTER `tenant_id`,
  ADD INDEX `idx_res_preset` (`tenant_id`, `preset_key`);

ALTER TABLE `{{PREFIX}}staff_profiles`
  ADD COLUMN `preset_key` VARCHAR(80) NULL AFTER `tenant_id`,
  ADD INDEX `idx_staff_preset` (`tenant_id`, `preset_key`);
