-- Additive migration for authorized runtime auth settings management
CREATE TABLE IF NOT EXISTS `{{PREFIX}}auth_settings` (
  `id` CHAR(36) NOT NULL,
  `setting_key` VARCHAR(100) NOT NULL,
  `setting_value` JSON NOT NULL,
  `updated_by` CHAR(36) NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_{{PREFIX}}auth_settings_key` (`setting_key`),
  CONSTRAINT `fk_{{PREFIX}}auth_settings_user`
    FOREIGN KEY (`updated_by`) REFERENCES `{{PREFIX}}users` (`id`)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
