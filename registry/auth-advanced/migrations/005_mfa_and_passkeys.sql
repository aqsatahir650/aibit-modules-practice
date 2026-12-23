-- Migration 005: MFA methods (TOTP), recovery codes, and WebAuthn passkeys

CREATE TABLE IF NOT EXISTS `{{PREFIX}}mfa_methods` (
  `id` CHAR(36) NOT NULL,
  `user_id` CHAR(36) NOT NULL,
  `type` ENUM('totp', 'email_otp', 'sms_otp') NOT NULL,
  `label` VARCHAR(100) NULL,
  `secret_encrypted` TEXT NULL,
  `is_verified` TINYINT(1) NOT NULL DEFAULT 0,
  `is_primary` TINYINT(1) NOT NULL DEFAULT 0,
  `last_used_at` DATETIME(6) NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_{{PREFIX}}mfa_user_type` (`user_id`, `type`),
  CONSTRAINT `fk_{{PREFIX}}mfa_user`
    FOREIGN KEY (`user_id`) REFERENCES `{{PREFIX}}users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}recovery_codes` (
  `id` CHAR(36) NOT NULL,
  `user_id` CHAR(36) NOT NULL,
  `code_hash` CHAR(64) NOT NULL,
  `used_at` DATETIME(6) NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `idx_{{PREFIX}}rc_user` (`user_id`, `used_at`),
  CONSTRAINT `fk_{{PREFIX}}rc_user`
    FOREIGN KEY (`user_id`) REFERENCES `{{PREFIX}}users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}passkey_credentials` (
  `id` CHAR(36) NOT NULL,
  `user_id` CHAR(36) NOT NULL,
  `credential_id` VARCHAR(512) NOT NULL,
  `credential_id_hash` CHAR(64) NOT NULL,
  `public_key` BLOB NOT NULL,
  `counter` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `device_type` VARCHAR(32) NULL,
  `backed_up` TINYINT(1) NOT NULL DEFAULT 0,
  `transports` JSON NULL,
  `friendly_name` VARCHAR(120) NOT NULL DEFAULT 'Passkey',
  `last_used_at` DATETIME(6) NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_{{PREFIX}}passkey_cred_hash` (`credential_id_hash`),
  KEY `idx_{{PREFIX}}passkey_user` (`user_id`),
  CONSTRAINT `fk_{{PREFIX}}passkey_user`
    FOREIGN KEY (`user_id`) REFERENCES `{{PREFIX}}users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
