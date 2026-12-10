-- Fixed-window rate limiting shared across serverless instances. The in-memory
-- limiter is still the default for a single long-running process and for tests;
-- this table is used when RATE_LIMIT_STORE=postgres (automatic on Vercel).
CREATE TABLE IF NOT EXISTS rate_limit_hits (
  key      TEXT        PRIMARY KEY,
  count    INTEGER     NOT NULL,
  reset_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rate_limit_hits_reset ON rate_limit_hits (reset_at);
