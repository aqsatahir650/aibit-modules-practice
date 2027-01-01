-- Migration 003: Verification challenges (OTP & magic links) and password reset tokens

CREATE TABLE IF NOT EXISTS `{{PREFIX}}verification_challenges` (
  `id` CHAR(36) NOT NULL,
  `user_id` CHAR(36) NULL,
  `channel` ENUM('email', 'sms') NOT NULL,
  `purpose` ENUM(
    'email_verification',
    'phone_verification',
    'passwordless_login',
    'magic_link_login',
    'password_reset',
    'mfa_challenge',
    'change_email',
    'change_phone',
    'sensitive_action'
  ) NOT NULL,
  `destination` VARCHAR(255) NOT NULL,
  `destination_hash` CHAR(64) NOT NULL,
  `secret_hmac` CHAR(64) NOT NULL,
  `attempts` INT UNSIGNED NOT NULL DEFAULT 0,
  `max_attempts` INT UNSIGNED NOT NULL DEFAULT 5,
  `resend_available_at` DATETIME(6) NOT NULL,
  `expires_at` DATETIME(6) NOT NULL,
  `consumed_at` DATETIME(6) NULL,
  `invalidated_at` DATETIME(6) NULL,
  `metadata` JSON NULL,
  `created_ip` VARCHAR(64) NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `idx_{{PREFIX}}vc_dest_purpose` (`destination_hash`, `purpose`, `created_at`),
  KEY `idx_{{PREFIX}}vc_user_purpose` (`user_id`, `purpose`),
  KEY `idx_{{PREFIX}}vc_exp` (`expires_at`),
  CONSTRAINT `fk_{{PREFIX}}vc_user`
    FOREIGN KEY (`user_id`) REFERENCES `{{PREFIX}}users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}password_reset_tokens` (
  `id` CHAR(36) NOT NULL,
  `user_id` CHAR(36) NOT NULL,
  `token_hash` CHAR(64) NOT NULL,
  `expires_at` DATETIME(6) NOT NULL,
  `used_at` DATETIME(6) NULL,
  `invalidated_at` DATETIME(6) NULL,
  `requested_ip` VARCHAR(64) NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_{{PREFIX}}prt_hash` (`token_hash`),
  KEY `idx_{{PREFIX}}prt_user` (`user_id`),
  KEY `idx_{{PREFIX}}prt_exp` (`expires_at`),
  CONSTRAINT `fk_{{PREFIX}}prt_user`
    FOREIGN KEY (`user_id`) REFERENCES `{{PREFIX}}users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
