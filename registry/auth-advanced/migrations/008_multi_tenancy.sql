-- Migration 008: Optional multi-tenancy tables (organizations, memberships, tenant roles)

CREATE TABLE IF NOT EXISTS `{{PREFIX}}organizations` (
  `id` CHAR(36) NOT NULL,
  `slug` VARCHAR(80) NOT NULL,
  `name` VARCHAR(160) NOT NULL,
  `status` ENUM('active', 'suspended', 'archived') NOT NULL DEFAULT 'active',
  `settings` JSON NULL,
  `created_by` CHAR(36) NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_{{PREFIX}}org_slug` (`slug`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}organization_memberships` (
  `id` CHAR(36) NOT NULL,
  `organization_id` CHAR(36) NOT NULL,
  `user_id` CHAR(36) NOT NULL,
  `status` ENUM('active', 'invited', 'suspended') NOT NULL DEFAULT 'active',
  `joined_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_{{PREFIX}}org_member` (`organization_id`, `user_id`),
  KEY `idx_{{PREFIX}}org_member_user` (`user_id`),
  CONSTRAINT `fk_{{PREFIX}}om_org`
    FOREIGN KEY (`organization_id`) REFERENCES `{{PREFIX}}organizations` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_{{PREFIX}}om_user`
    FOREIGN KEY (`user_id`) REFERENCES `{{PREFIX}}users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}tenant_roles` (
  `id` CHAR(36) NOT NULL,
  `organization_id` CHAR(36) NOT NULL,
  `slug` VARCHAR(64) NOT NULL,
  `name` VARCHAR(100) NOT NULL,
  `permissions` JSON NOT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_{{PREFIX}}tenant_role_slug` (`organization_id`, `slug`),
  CONSTRAINT `fk_{{PREFIX}}tr_org`
    FOREIGN KEY (`organization_id`) REFERENCES `{{PREFIX}}organizations` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{PREFIX}}tenant_role_assignments` (
  `membership_id` CHAR(36) NOT NULL,
  `tenant_role_id` CHAR(36) NOT NULL,
  `assigned_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`membership_id`, `tenant_role_id`),
  CONSTRAINT `fk_{{PREFIX}}tra_member`
    FOREIGN KEY (`membership_id`) REFERENCES `{{PREFIX}}organization_memberships` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_{{PREFIX}}tra_role`
    FOREIGN KEY (`tenant_role_id`) REFERENCES `{{PREFIX}}tenant_roles` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
