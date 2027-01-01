-- Migration 004: Social OAuth / OIDC linked accounts

CREATE TABLE IF NOT EXISTS `{{PREFIX}}social_accounts` (
  `id` CHAR(36) NOT NULL,
  `user_id` CHAR(36) NOT NULL,
  `provider` ENUM('google', 'github') NOT NULL,
  `provider_user_id` VARCHAR(255) NOT NULL,
  `provider_email` VARCHAR(255) NULL,
  `provider_email_verified` TINYINT(1) NOT NULL DEFAULT 0,
  `profile_data` JSON NULL,
  `linked_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `last_used_at` DATETIME(6) NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_{{PREFIX}}social_provider_uid` (`provider`, `provider_user_id`),
  KEY `idx_{{PREFIX}}social_user` (`user_id`),
  CONSTRAINT `fk_{{PREFIX}}social_user`
    FOREIGN KEY (`user_id`) REFERENCES `{{PREFIX}}users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
