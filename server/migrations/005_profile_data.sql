ALTER TABLE users
  ADD COLUMN profile_data JSONB NOT NULL DEFAULT '{}'::jsonb;
