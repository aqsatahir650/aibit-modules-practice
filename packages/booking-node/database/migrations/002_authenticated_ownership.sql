ALTER TABLE booking_reservations
ADD COLUMN owner_user_id VARCHAR(128) NULL,
ADD INDEX idx_booking_owner (tenant_id, owner_user_id);