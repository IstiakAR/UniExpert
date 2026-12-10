-- 017_email_change_otp.sql
-- Email changes are confirmed with a code sent to the new address. The code
-- is tied to the account that asked for it, so nobody else can redeem it.

ALTER TABLE otp_codes
  DROP CONSTRAINT IF EXISTS otp_codes_purpose_check;

ALTER TABLE otp_codes
  ADD CONSTRAINT otp_codes_purpose_check
  CHECK (purpose IN ('register', 'forgot_password', 'change_email'));

ALTER TABLE otp_codes
  ADD COLUMN IF NOT EXISTS user_id BIGINT REFERENCES users(id) ON DELETE CASCADE;
