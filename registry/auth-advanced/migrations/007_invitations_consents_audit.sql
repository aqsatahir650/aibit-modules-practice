-- Migration 007: Invitations, legal consents, and security audit logs

CREATE TABLE IF NOT EXISTS `{{PREFIX}}invitations` (
  `id` CHAR(36) NOT NULL,
  `email` VARCHAR(255) NULL,
  `email_normalized` VARCHAR(255) NULL,
  `token_hash` CHAR(64) NOT NULL,
  `role_slugs` JSON NULL,
  `tenant_id` CHAR(36) NULL,
  `invited_by` CHAR(36) NULL,
  `expires_at` DATETIME(6) NOT NULL,
  `accepted_at` DATETIME(6) NULL,
  `accepted_by` CHAR(36) NULL,
  `revoked_at` DATETIME(6) NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_{{PREFIX}}inv_token` (`token_hash`),
  KEY `idx_{{PREFIX}}inv_email` (`email_normalized`),
  KEY `idx_{{PREFIX}}inv_exp` (`expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}user_consents` (
  `id` CHAR(36) NOT NULL,
  `user_id` CHAR(36) NOT NULL,
  `consent_type` ENUM('terms', 'privacy', 'marketing') NOT NULL,
  `version` VARCHAR(64) NOT NULL DEFAULT '1.0',
  `granted` TINYINT(1) NOT NULL DEFAULT 1,
  `ip_address` VARCHAR(64) NULL,
  `user_agent` VARCHAR(255) NULL,
  `recorded_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `idx_{{PREFIX}}consents_user_type` (`user_id`, `consent_type`, `recorded_at`),
  CONSTRAINT `fk_{{PREFIX}}consents_user`
    FOREIGN KEY (`user_id`) REFERENCES `{{PREFIX}}users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}security_audit_logs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` CHAR(36) NULL,
  `actor_id` CHAR(36) NULL,
  `tenant_id` CHAR(36) NULL,
  `event_type` VARCHAR(80) NOT NULL,
  `severity` ENUM('info', 'warning', 'critical') NOT NULL DEFAULT 'info',
  `ip_address` VARCHAR(64) NULL,
  `user_agent` VARCHAR(255) NULL,
  `metadata` JSON NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `idx_{{PREFIX}}audit_user` (`user_id`, `created_at`),
  KEY `idx_{{PREFIX}}audit_event` (`event_type`, `created_at`),
  KEY `idx_{{PREFIX}}audit_tenant` (`tenant_id`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
