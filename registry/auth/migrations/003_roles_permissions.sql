CREATE TABLE IF NOT EXISTS aibit_roles (
    role_id INT NOT NULL AUTO_INCREMENT,
    role_name VARCHAR(64) NOT NULL,
    description VARCHAR(255) NULL,
    PRIMARY KEY (role_id),
    UNIQUE KEY uq_aibit_roles_name (role_name)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS aibit_permissions (
    permission_id INT NOT NULL AUTO_INCREMENT,
    permission_name VARCHAR(128) NOT NULL,
    description VARCHAR(255) NULL,
    PRIMARY KEY (permission_id),
    UNIQUE KEY uq_aibit_permissions_name (permission_name)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS aibit_role_permissions (
    role_id INT NOT NULL,
    permission_id INT NOT NULL,
    PRIMARY KEY (role_id, permission_id),
    CONSTRAINT fk_aibit_role_permissions_role
        FOREIGN KEY (role_id)
        REFERENCES aibit_roles (role_id)
        ON DELETE CASCADE,
    CONSTRAINT fk_aibit_role_permissions_permission
        FOREIGN KEY (permission_id)
        REFERENCES aibit_permissions (permission_id)
        ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS aibit_user_roles (
    user_id INT NOT NULL,
    role_id INT NOT NULL,
    PRIMARY KEY (user_id, role_id),
    CONSTRAINT fk_aibit_user_roles_user
        FOREIGN KEY (user_id)
        REFERENCES users (userId)
        ON DELETE CASCADE,
    CONSTRAINT fk_aibit_user_roles_role
        FOREIGN KEY (role_id)
        REFERENCES aibit_roles (role_id)
        ON DELETE CASCADE
) ENGINE=InnoDB;

INSERT INTO aibit_roles (role_name, description)
SELECT 'customer', 'Ordinary customer account'
WHERE NOT EXISTS (
    SELECT 1 FROM aibit_roles WHERE role_name = 'customer'
);

INSERT INTO aibit_roles (role_name, description)
SELECT 'admin', 'Administrative account'
WHERE NOT EXISTS (
    SELECT 1 FROM aibit_roles WHERE role_name = 'admin'
);

INSERT INTO aibit_permissions (permission_name, description)
SELECT 'auth.profile.read', 'Read own authentication profile'
WHERE NOT EXISTS (
    SELECT 1 FROM aibit_permissions
    WHERE permission_name = 'auth.profile.read'
);

INSERT INTO aibit_permissions (permission_name, description)
SELECT 'auth.admin', 'Administer authentication'
WHERE NOT EXISTS (
    SELECT 1 FROM aibit_permissions
    WHERE permission_name = 'auth.admin'
);

INSERT INTO aibit_role_permissions (role_id, permission_id)
SELECT r.role_id, p.permission_id
FROM aibit_roles r
CROSS JOIN aibit_permissions p
WHERE r.role_name = 'customer'
  AND p.permission_name = 'auth.profile.read'
  AND NOT EXISTS (
      SELECT 1
      FROM aibit_role_permissions rp
      WHERE rp.role_id = r.role_id
        AND rp.permission_id = p.permission_id
  );

INSERT INTO aibit_role_permissions (role_id, permission_id)
SELECT r.role_id, p.permission_id
FROM aibit_roles r
CROSS JOIN aibit_permissions p
WHERE r.role_name = 'admin'
  AND p.permission_name IN (
      'auth.profile.read',
      'auth.admin'
  )
  AND NOT EXISTS (
      SELECT 1
      FROM aibit_role_permissions rp
      WHERE rp.role_id = r.role_id
        AND rp.permission_id = p.permission_id
  );
