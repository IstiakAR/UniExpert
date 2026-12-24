-- Move file bytes out of Postgres and into Neon Object Storage (S3 API).
--
-- Existing rows stay where they are: `data` becomes nullable so new rows can
-- omit bytes, while legacy rows keep their BYTEA until an explicit cleanup
-- step runs. `object_key` null means "bytes are still in `data`". All
-- additions are additive so re-running or rolling back the app is safe.

ALTER TABLE media_objects
  ALTER COLUMN data DROP NOT NULL;

ALTER TABLE media_objects
  ADD COLUMN IF NOT EXISTS user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS object_key TEXT,
  ADD COLUMN IF NOT EXISTS original_name TEXT,
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'post',
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'ready',
  ADD COLUMN IF NOT EXISTS multipart_upload_id TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'media_objects_category_check'
  ) THEN
    ALTER TABLE media_objects
      ADD CONSTRAINT media_objects_category_check
      CHECK (category IN ('post', 'profile', 'cover'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'media_objects_status_check'
  ) THEN
    ALTER TABLE media_objects
      ADD CONSTRAINT media_objects_status_check
      CHECK (status IN ('pending', 'ready', 'failed'));
  END IF;
  -- Either the bytes are in Postgres (legacy) or the object has a storage key.
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'media_objects_storage_check'
  ) THEN
    ALTER TABLE media_objects
      ADD CONSTRAINT media_objects_storage_check
      CHECK (object_key IS NOT NULL OR data IS NOT NULL);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_media_objects_object_key
  ON media_objects (object_key) WHERE object_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_media_objects_user
  ON media_objects (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_media_objects_pending
  ON media_objects (created_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_media_objects_category_status
  ON media_objects (category, status);

-- Profile and cover photos become media UUID references instead of base64
-- data URLs inside users.profile_data. ON DELETE SET NULL keeps user rows
-- intact if a media row is ever removed.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS profile_photo_id UUID REFERENCES media_objects(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cover_photo_id UUID REFERENCES media_objects(id) ON DELETE SET NULL;
