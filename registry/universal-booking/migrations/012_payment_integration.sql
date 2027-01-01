-- Feature: payment-integration (optional)
-- Prerequisite: 006_appointment_booking.sql

CREATE TABLE IF NOT EXISTS `{{PREFIX}}payment_transactions` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `tenant_id` VARCHAR(128) NOT NULL DEFAULT 'default',
  `booking_id` BIGINT UNSIGNED NOT NULL,
  `provider_name` VARCHAR(64) NOT NULL,
  `provider_intent_id` VARCHAR(128) NULL,
  `payment_mode` ENUM('pay_later', 'pay_at_location', 'deposit', 'full') NOT NULL,
  `transaction_type` ENUM('charge', 'refund', 'partial_refund') NOT NULL DEFAULT 'charge',
  `amount_minor` BIGINT NOT NULL,
  `currency` CHAR(3) NOT NULL DEFAULT 'USD',
  `status` ENUM('pending', 'succeeded', 'failed', 'expired', 'refunded') NOT NULL DEFAULT 'pending',
  `idempotency_key` VARCHAR(128) NULL,
  `metadata_json` JSON NULL,
  `expires_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_{{PREFIX}}pay_provider_intent` (`provider_name`, `provider_intent_id`, `transaction_type`),
  KEY `idx_{{PREFIX}}pay_booking` (`booking_id`, `status`),
  CONSTRAINT `fk_{{PREFIX}}pay_booking` FOREIGN KEY (`booking_id`) REFERENCES `{{PREFIX}}bookings` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
