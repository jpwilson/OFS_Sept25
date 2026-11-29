-- follow_asks_and_blocks (upgrade), Alembic revision d5e2a7c41f90 (revises c0c2591525d3).
--
-- NOT APPLIED AUTOMATICALLY; paste into the Supabase SQL editor.
--
-- Adds follow_asks (how many times one member has asked to follow another) and
-- user_blocks, and lets follows.status hold 'cancelled' (a withdrawn request).
-- The server works without these tables, so this may be run after the code is live.
--
-- Before: SELECT version_num FROM alembic_version; should return c0c2591525d3.
-- Run it whole. It is one transaction: if it stops (for example on the 5 s lock
-- timeout), nothing was applied. Every statement is safe to run again.
--
-- Generated offline; do not edit by hand (tests/test_follow_blocks_migration.py compares it):
--   cd backend && DATABASE_URL='postgresql://offline@localhost/offline' alembic upgrade c0c2591525d3:d5e2a7c41f90 --sql

BEGIN;

-- Running upgrade c0c2591525d3 -> d5e2a7c41f90

SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS follow_asks (
    follower_id INTEGER NOT NULL,
    following_id INTEGER NOT NULL,
    asks SMALLINT DEFAULT 0 NOT NULL,
    last_asked_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
    PRIMARY KEY (follower_id, following_id),
    FOREIGN KEY(follower_id) REFERENCES users (id) ON DELETE CASCADE,
    FOREIGN KEY(following_id) REFERENCES users (id) ON DELETE CASCADE,
    CONSTRAINT follow_asks_asks_check CHECK (asks >= 0)
);

CREATE TABLE IF NOT EXISTS user_blocks (
    id SERIAL NOT NULL,
    blocker_id INTEGER NOT NULL,
    blocked_id INTEGER NOT NULL,
    created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
    request_shown VARCHAR(10),
    PRIMARY KEY (id),
    CONSTRAINT user_blocks_pair_key UNIQUE (blocker_id, blocked_id),
    FOREIGN KEY(blocker_id) REFERENCES users (id) ON DELETE CASCADE,
    FOREIGN KEY(blocked_id) REFERENCES users (id) ON DELETE CASCADE,
    CONSTRAINT user_blocks_not_self CHECK (blocker_id <> blocked_id),
    CONSTRAINT user_blocks_request_shown_check CHECK (request_shown IN ('pending','rejected'))
);

CREATE INDEX IF NOT EXISTS ix_user_blocks_blocked_id ON user_blocks (blocked_id);

ALTER TABLE public.follow_asks ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.user_blocks ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE public.follow_asks, public.user_blocks FROM anon;
    REVOKE ALL ON SEQUENCE public.user_blocks_id_seq FROM anon;
  END IF;
END
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE public.follow_asks, public.user_blocks FROM authenticated;
    REVOKE ALL ON SEQUENCE public.user_blocks_id_seq FROM authenticated;
  END IF;
END
$$;

DO $$
DECLARE
  con record;
  dropped integer := 0;
BEGIN
  FOR con IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.follows'::regclass AND contype = 'c'
      AND strpos(lower(pg_get_constraintdef(oid)), 'status') > 0
      AND strpos(lower(pg_get_constraintdef(oid)), 'cancelled') = 0
  LOOP
    EXECUTE 'ALTER TABLE public.follows DROP CONSTRAINT ' || quote_ident(con.conname);
    dropped := dropped + 1;
  END LOOP;
  IF dropped > 0 AND NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.follows'::regclass AND contype = 'c'
      AND strpos(lower(pg_get_constraintdef(oid)), 'status') > 0
  ) THEN
    ALTER TABLE public.follows ADD CONSTRAINT follows_status_check
      CHECK (status IN ('pending','accepted','rejected','cancelled'));
  END IF;
END
$$;

UPDATE alembic_version SET version_num='d5e2a7c41f90' WHERE alembic_version.version_num = 'c0c2591525d3';

COMMIT;

