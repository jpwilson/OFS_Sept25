"""follow_asks_and_blocks

Asking again after a decline (follow_asks counts the asks per pair) and blocking
(user_blocks). Also lets follows.status hold 'cancelled', which the server writes when a
request is withdrawn.

Not applied automatically: the owner pastes the generated SQL
(backend/migrations/follow_asks_and_blocks.upgrade.sql) into the Supabase SQL editor.
The code runs without these tables (app/utils/follow_guard.py), so the SQL may be run
after the code is live. Every statement can be run again: the tables and the index are
created only if missing, and the status check is replaced only while it lacks
'cancelled'.

Revision ID: d5e2a7c41f90
Revises: c0c2591525d3
Create Date: 2026-11-29 12:00:00.000000

"""
from typing import Sequence, Union

from alembic import op


# revision identifiers, used by Alembic.
revision: str = 'd5e2a7c41f90'
down_revision: Union[str, None] = 'c0c2591525d3'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


# The browser never reads tables directly; the backend connects as the table owner,
# so the new tables get RLS with no policies and no grants for the API roles.
API_ROLES = ("anon", "authenticated")

# Written by hand, not with op.create_table, so that they read IF NOT EXISTS; they match
# app/models/follow_ask.py and app/models/user_block.py.
CREATE_FOLLOW_ASKS = """\
CREATE TABLE IF NOT EXISTS follow_asks (
    follower_id INTEGER NOT NULL,
    following_id INTEGER NOT NULL,
    asks SMALLINT DEFAULT 0 NOT NULL,
    last_asked_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
    PRIMARY KEY (follower_id, following_id),
    FOREIGN KEY(follower_id) REFERENCES users (id) ON DELETE CASCADE,
    FOREIGN KEY(following_id) REFERENCES users (id) ON DELETE CASCADE,
    CONSTRAINT follow_asks_asks_check CHECK (asks >= 0)
)"""

CREATE_USER_BLOCKS = """\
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
)"""

CREATE_BLOCKED_INDEX = "CREATE INDEX IF NOT EXISTS ix_user_blocks_blocked_id ON user_blocks (blocked_id)"

# A check on follows.status that predates 'cancelled' (supabase_init.sql declares
# status IN ('pending','accepted','rejected')) is replaced by one that allows it.
# Nothing happens when there is no such check or when it already allows 'cancelled'.
# (No percent signs, so the text passes through the database driver unchanged.)
ALLOW_CANCELLED_FOLLOWS = """\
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
$$"""


def _is_postgres() -> bool:
    return op.get_context().dialect.name == "postgresql"


def _fail_fast_on_locks() -> None:
    """Fail rather than queue behind writes to users and follows (the new foreign keys
    lock users; replacing the status check locks follows)."""
    if _is_postgres():
        op.execute("SET LOCAL lock_timeout = '5s'")


def upgrade() -> None:
    if not _is_postgres():
        raise RuntimeError("follow_asks_and_blocks is written for Postgres only")
    _fail_fast_on_locks()

    op.execute(CREATE_FOLLOW_ASKS)
    op.execute(CREATE_USER_BLOCKS)
    op.execute(CREATE_BLOCKED_INDEX)

    op.execute('ALTER TABLE public.follow_asks ENABLE ROW LEVEL SECURITY')
    op.execute('ALTER TABLE public.user_blocks ENABLE ROW LEVEL SECURITY')
    for role in API_ROLES:
        op.execute(
            "DO $$\n"
            "BEGIN\n"
            f"  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{role}') THEN\n"
            f"    REVOKE ALL ON TABLE public.follow_asks, public.user_blocks FROM {role};\n"
            f"    REVOKE ALL ON SEQUENCE public.user_blocks_id_seq FROM {role};\n"
            "  END IF;\n"
            "END\n"
            "$$")

    op.execute(ALLOW_CANCELLED_FOLLOWS)


def downgrade() -> None:
    # The follows status check keeps 'cancelled': the server writes it on every
    # withdrawn request, so taking it away would break withdrawing.
    _fail_fast_on_locks()

    op.execute('DROP INDEX IF EXISTS ix_user_blocks_blocked_id')
    op.execute('DROP TABLE IF EXISTS user_blocks')
    op.execute('DROP TABLE IF EXISTS follow_asks')
