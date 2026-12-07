-- 014_group_invites.sql
-- Groups become invite-based: the owner adds people, each person gets an
-- invitation they can accept or decline. A declined invite deletes the row,
-- so `status` only ever holds 'invited' or 'active'.

ALTER TABLE group_members
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS invited_by BIGINT REFERENCES users(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'group_members_status_check'
  ) THEN
    ALTER TABLE group_members
      ADD CONSTRAINT group_members_status_check CHECK (status IN ('invited', 'active'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_group_members_user ON group_members(user_id, status);
