-- Migration 002: Sessions, refresh token families, and login attempts

CREATE TABLE IF NOT EXISTS `{{PREFIX}}auth_sessions` (
  `id` CHAR(36) NOT NULL,
  `user_id` CHAR(36) NOT NULL,
  `token_family_id` CHAR(36) NOT NULL,
  `remember_me` TINYINT(1) NOT NULL DEFAULT 0,
  `device_label` VARCHAR(180) NULL,
  `user_agent_summary` VARCHAR(255) NULL,
  `ip_prefix` VARCHAR(64) NULL,
  `active_tenant_id` CHAR(36) NULL,
  `last_active_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `idle_expires_at` DATETIME(6) NOT NULL,
  `absolute_expires_at` DATETIME(6) NOT NULL,
  `revoked_at` DATETIME(6) NULL,
  `revoked_reason` VARCHAR(120) NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `idx_{{PREFIX}}sessions_user` (`user_id`, `revoked_at`),
  KEY `idx_{{PREFIX}}sessions_family` (`token_family_id`),
  KEY `idx_{{PREFIX}}sessions_exp` (`absolute_expires_at`),
  CONSTRAINT `fk_{{PREFIX}}sessions_user`
    FOREIGN KEY (`user_id`) REFERENCES `{{PREFIX}}users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}refresh_tokens` (
  `id` CHAR(36) NOT NULL,
  `session_id` CHAR(36) NOT NULL,
  `user_id` CHAR(36) NOT NULL,
  `token_family_id` CHAR(36) NOT NULL,
  `token_hash` CHAR(64) NOT NULL,
  `replaced_by_token_id` CHAR(36) NULL,
  `expires_at` DATETIME(6) NOT NULL,
  `used_at` DATETIME(6) NULL,
  `revoked_at` DATETIME(6) NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_{{PREFIX}}rt_hash` (`token_hash`),
  KEY `idx_{{PREFIX}}rt_session` (`session_id`),
  KEY `idx_{{PREFIX}}rt_family` (`token_family_id`),
  CONSTRAINT `fk_{{PREFIX}}rt_session`
    FOREIGN KEY (`session_id`) REFERENCES `{{PREFIX}}auth_sessions` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_{{PREFIX}}rt_user`
    FOREIGN KEY (`user_id`) REFERENCES `{{PREFIX}}users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}login_attempts` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `identifier_hash` CHAR(64) NOT NULL,
  `user_id` CHAR(36) NULL,
  `ip_address` VARCHAR(64) NOT NULL,
  `method` VARCHAR(32) NOT NULL,
  `success` TINYINT(1) NOT NULL DEFAULT 0,
  `failure_reason` VARCHAR(100) NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `idx_{{PREFIX}}attempts_ident` (`identifier_hash`, `created_at`),
  KEY `idx_{{PREFIX}}attempts_ip` (`ip_address`, `created_at`),
  KEY `idx_{{PREFIX}}attempts_user` (`user_id`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
