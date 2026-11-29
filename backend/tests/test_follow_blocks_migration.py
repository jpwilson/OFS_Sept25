"""
The follow asks and blocks migration (d5e2a7c41f90): it is the single head on top of the
family notes revision, its offline SQL matches the committed hand-off files, every model
column is in it, and it can be run twice (IF NOT EXISTS, a status check that only
changes while it lacks 'cancelled'). No database is contacted.

    cd backend && .venv/bin/python -m unittest tests.test_follow_blocks_migration -v
"""
import io
import re
import unittest
from pathlib import Path
from unittest import mock

from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory

import app.models  # noqa: F401  (registers every table)
from app.core.config import settings
from app.models.follow_ask import FollowAsk
from app.models.user_block import UserBlock

BACKEND = Path(__file__).resolve().parent.parent
REV, BASE = "d5e2a7c41f90", "c0c2591525d3"
PLACEHOLDER_URL = "postgresql://offline@localhost/offline"
NAME = "follow_asks_and_blocks"


def alembic_config(buffer=None) -> Config:
    cfg = Config(output_buffer=buffer)
    cfg.set_main_option("script_location", str(BACKEND / "alembic"))
    return cfg


def offline_sql(direction: str) -> str:
    buffer = io.StringIO()
    with mock.patch.object(settings, "DATABASE_URL", PLACEHOLDER_URL):
        if direction == "upgrade":
            command.upgrade(alembic_config(buffer), f"{BASE}:{REV}", sql=True)
        else:
            command.downgrade(alembic_config(buffer), f"{REV}:{BASE}", sql=True)
    return buffer.getvalue()


def committed_sql(direction: str):
    text_ = (BACKEND / "migrations" / f"{NAME}.{direction}.sql").read_text()
    header, _, body = text_.partition("\n\n")
    return header, body


def create_block(sql: str, table: str) -> str:
    match = re.search(rf"CREATE TABLE IF NOT EXISTS {table} \((.*?)\n\);", sql, re.S)
    assert match, f"no CREATE TABLE IF NOT EXISTS {table}"
    return match.group(1)


class RevisionTest(unittest.TestCase):
    def test_the_chain_ends_at_the_new_head(self):
        script = ScriptDirectory.from_config(alembic_config())
        self.assertEqual(script.get_heads(), [REV])
        self.assertEqual(script.get_revision(REV).down_revision, BASE)
        chain = [r.revision for r in script.walk_revisions()]
        self.assertEqual(chain[0], REV)
        self.assertEqual(chain[1], BASE)


class OfflineSqlTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.upgrade = offline_sql("upgrade")
        cls.downgrade = offline_sql("downgrade")

    def test_one_transaction_with_a_lock_timeout_first(self):
        sql = self.upgrade
        self.assertTrue(sql.lstrip().startswith("BEGIN;"))
        self.assertTrue(sql.rstrip().endswith("COMMIT;"))
        self.assertEqual(sql.count("BEGIN;"), 1)
        self.assertLess(sql.index("SET LOCAL lock_timeout = '5s';"), sql.index("CREATE TABLE"))

    def test_every_model_column_is_created(self):
        for model in (FollowAsk, UserBlock):
            body = create_block(self.upgrade, model.__tablename__)
            for column in model.__table__.columns:
                self.assertRegex(body, rf"\n    {column.name} ", f"{model.__tablename__}.{column.name}")
            for constraint in model.__table__.constraints:
                if constraint.name:
                    self.assertIn(f"CONSTRAINT {constraint.name} ", body)
        self.assertIn("PRIMARY KEY (follower_id, following_id)", create_block(self.upgrade, "follow_asks"))
        self.assertIn("UNIQUE (blocker_id, blocked_id)", create_block(self.upgrade, "user_blocks"))
        self.assertIn("CHECK (blocker_id <> blocked_id)", self.upgrade)
        self.assertIn("CHECK (request_shown IN ('pending','rejected'))", self.upgrade)
        self.assertIn("CHECK (asks >= 0)", self.upgrade)
        self.assertEqual(self.upgrade.count("ON DELETE CASCADE"), 4)

    def test_it_can_be_run_twice(self):
        sql = self.upgrade
        self.assertNotRegex(sql, r"CREATE TABLE (?!IF NOT EXISTS)")
        self.assertNotRegex(sql, r"CREATE INDEX (?!IF NOT EXISTS)")
        self.assertIn("CREATE INDEX IF NOT EXISTS ix_user_blocks_blocked_id ON user_blocks (blocked_id);", sql)

    def test_row_level_security_and_revokes(self):
        sql = self.upgrade
        for table in ("follow_asks", "user_blocks"):
            self.assertIn(f"ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY;", sql)
        for role in ("anon", "authenticated"):
            self.assertIn(f"IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{role}')", sql)
            self.assertIn(f"REVOKE ALL ON TABLE public.follow_asks, public.user_blocks FROM {role};", sql)
            self.assertIn(f"REVOKE ALL ON SEQUENCE public.user_blocks_id_seq FROM {role};", sql)

    def test_the_follows_status_check_allows_cancelled(self):
        sql = self.upgrade
        start = sql.index("DO $$\nDECLARE")
        block = sql[start:sql.index("$$;", start)]
        self.assertIn("conrelid = 'public.follows'::regclass AND contype = 'c'", block)
        self.assertIn("strpos(lower(pg_get_constraintdef(oid)), 'status') > 0", block)
        # only checks that lack 'cancelled' are dropped, and the new one is added once
        self.assertIn("strpos(lower(pg_get_constraintdef(oid)), 'cancelled') = 0", block)
        self.assertIn("DROP CONSTRAINT ' || quote_ident(con.conname)", block)
        self.assertIn("IF dropped > 0 AND NOT EXISTS", block)
        self.assertEqual(block.count("ADD CONSTRAINT follows_status_check"), 1)
        self.assertIn("CHECK (status IN ('pending','accepted','rejected','cancelled'))", block)
        self.assertNotIn("%", sql, "a percent sign would be read by the database driver")

    def test_alembic_version_moves_from_the_family_notes_revision(self):
        self.assertIn(f"UPDATE alembic_version SET version_num='{REV}' WHERE alembic_version.version_num = '{BASE}';",
                      self.upgrade)
        self.assertNotIn("CREATE TABLE alembic_version", self.upgrade)

    def test_downgrade_drops_the_tables_and_keeps_the_status_check(self):
        sql = self.downgrade
        self.assertTrue(sql.lstrip().startswith("BEGIN;"))
        self.assertTrue(sql.rstrip().endswith("COMMIT;"))
        order = [sql.index(s) for s in ("DROP INDEX IF EXISTS ix_user_blocks_blocked_id;",
                                        "DROP TABLE IF EXISTS user_blocks;", "DROP TABLE IF EXISTS follow_asks;")]
        self.assertEqual(order, sorted(order))
        self.assertNotIn("follows_status_check", sql)
        self.assertIn(f"UPDATE alembic_version SET version_num='{BASE}' WHERE alembic_version.version_num = '{REV}';",
                      sql)

    def test_committed_files_match_the_generated_sql(self):
        for direction, generated in (("upgrade", self.upgrade), ("downgrade", self.downgrade)):
            header, body = committed_sql(direction)
            self.assertTrue(all(line.startswith("--") for line in header.splitlines()), direction)
            self.assertIn("NOT APPLIED AUTOMATICALLY; paste into the Supabase SQL editor.", header)
            self.assertEqual(body, generated,
                             f"migrations/{NAME}.{direction}.sql is out of date: regenerate it "
                             "with the command in its header")


if __name__ == "__main__":
    unittest.main()
