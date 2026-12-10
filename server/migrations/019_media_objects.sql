-- Media bytes live in Postgres so uploads survive on hosts with an ephemeral,
-- read-only filesystem (Vercel). Post rows keep the same
-- [{ type, mimeType, name, url: '/media/<uuid>' }] JSON they had with files on
-- disk, so only the storage layer changes.
CREATE TABLE IF NOT EXISTS media_objects (
  id         UUID PRIMARY KEY,
  mime_type  TEXT        NOT NULL,
  byte_size  INTEGER     NOT NULL CHECK (byte_size >= 0),
  data       BYTEA       NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Old rows still point at /uploads/<file>, so those keep working when the
-- directory is present (local development). New uploads never touch disk.
CREATE INDEX IF NOT EXISTS idx_media_objects_created ON media_objects (created_at);
