-- PackCrafter launch waitlist for Neon Postgres.
-- Apply this migration to the database referenced by DATABASE_URL.

CREATE TABLE IF NOT EXISTS waitlist (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email TEXT NOT NULL UNIQUE CHECK (
    email = lower(email)
    AND char_length(email) BETWEEN 3 AND 254
  ),
  source TEXT NOT NULL DEFAULT 'coming-soon-landing',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_waitlist_created_at
  ON waitlist(created_at DESC);

COMMENT ON TABLE waitlist IS 'Email addresses awaiting the PackCrafter launch';
