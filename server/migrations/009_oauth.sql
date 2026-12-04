-- Google (institutional Gmail) sign-in.
--
-- A separate table from users so an account holds at most one Google identity,
-- and so unlinking never touches the password hash. google_sub is Google's
-- stable subject id — never the email, which a user can change.
CREATE TABLE IF NOT EXISTS oauth_accounts (
  provider    TEXT        NOT NULL,           -- 'google'
  subject     TEXT        NOT NULL,           -- Google `sub` claim
  user_id     BIGINT      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email       TEXT        NOT NULL,           -- email at link time, for display
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, subject)
);

-- One Google account per member, and one member per Google account.
CREATE UNIQUE INDEX IF NOT EXISTS idx_oauth_accounts_user
  ON oauth_accounts(provider, user_id);

CREATE INDEX IF NOT EXISTS idx_oauth_accounts_email
  ON oauth_accounts(email);
