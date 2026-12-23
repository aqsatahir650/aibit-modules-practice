-- Migration 010: Bind password reset authorizations to the verified OTP challenge.
-- Applied once by the migration tracker. Earlier migrations stay unchanged.

ALTER TABLE `{{PREFIX}}password_reset_tokens`
  ADD COLUMN `challenge_id` CHAR(36) NULL AFTER `user_id`,
  ADD COLUMN `purpose` VARCHAR(32) NOT NULL DEFAULT 'password_reset' AFTER `challenge_id`;

CREATE INDEX `idx_{{PREFIX}}prt_challenge`
  ON `{{PREFIX}}password_reset_tokens` (`challenge_id`);
