CREATE TABLE IF NOT EXISTS aibit_sessions (

    session_id VARCHAR(128)
        CHARACTER SET ascii
        COLLATE ascii_bin
        NOT NULL,

    session_data LONGTEXT NOT NULL,

    expires_at BIGINT UNSIGNED NOT NULL,

    PRIMARY KEY (session_id),

    INDEX idx_aibit_session_expiry (expires_at)

) ENGINE=InnoDB;