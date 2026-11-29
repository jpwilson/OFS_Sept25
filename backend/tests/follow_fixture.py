"""
Shared set-up for the ask-again, mute and block tests: Johnny asks to follow Susie.

The database is SQLite with real savepoints (make_engine(savepoints=True)), as
app/utils/follow_guard.py runs its calls inside Session.begin_nested(). With
tables_ready=False the two new tables are dropped first, as on a server where the
owner has not run follow_asks_and_blocks.upgrade.sql yet.
"""
import re
import unittest
from contextlib import contextmanager
from unittest import mock

from fastapi.testclient import TestClient
from sqlalchemy import event as sa_event
from sqlalchemy.orm import sessionmaker

from tests.helpers import make_engine, add_user

from app.core.database import get_db
from app.core.deps import get_current_user
from app.models.follow import Follow
from app.models.follow_ask import FollowAsk
from app.models.user_block import UserBlock
from app.utils import follow_guard

API = "/api/v1/users"
NEW_TABLES = re.compile(r"\b(follow_asks|user_blocks)\b")
TRANSACTION_CONTROL = re.compile(r"^\s*(BEGIN|SAVEPOINT|RELEASE|ROLLBACK)\b", re.I)


class FollowCase(unittest.TestCase):
    tables_ready = True

    def setUp(self):
        from app.main import app
        follow_guard._tables_ready = False
        self.addCleanup(setattr, follow_guard, "_tables_ready", False)

        engine = self.engine = make_engine(savepoints=True)
        if not self.tables_ready:
            with engine.begin() as conn:
                conn.exec_driver_sql("DROP TABLE user_blocks")
                conn.exec_driver_sql("DROP TABLE follow_asks")
        db = self.db = sessionmaker(bind=engine)()
        self.johnny = add_user(db, "johnny", full_name="Johnny Hart")
        self.susie = add_user(db, "susie", full_name="Susie Park", display_name="Susie")
        db.commit()

        self.me = self.johnny
        app.dependency_overrides[get_db] = lambda: db
        app.dependency_overrides[get_current_user] = lambda: self.me
        self.addCleanup(app.dependency_overrides.clear)
        self.client = TestClient(app, raise_server_exceptions=False)

        # no email leaves the tests; each call is one follow-request email
        p = mock.patch("app.api.users.send_follow_request_email")
        self.emails = p.start()
        self.addCleanup(p.stop)
        p = mock.patch("app.api.users.send_new_follower_email")
        p.start()
        self.addCleanup(p.stop)

    def tearDown(self):
        self.db.close()

    # -- acting as someone ----------------------------------------------------
    @contextmanager
    def acting_as(self, user):
        before, self.me = self.me, user
        try:
            yield
        finally:
            self.me = before

    def ask(self, whom="susie"):
        return self.client.post(f"{API}/{whom}/follow")

    def withdraw(self, whom="susie"):
        return self.client.delete(f"{API}/{whom}/follow")

    def is_following(self, whom="susie"):
        r = self.client.get(f"{API}/{whom}/is-following")
        self.assertEqual(r.status_code, 200, r.text)
        return r.json()

    def requests_to(self, user):
        with self.acting_as(user):
            r = self.client.get(f"{API}/me/follow-requests")
        self.assertEqual(r.status_code, 200, r.text)
        return r.json()

    def answer(self, user, asker, verb):
        """user accepts or rejects asker's pending request."""
        row = next(r for r in self.requests_to(user) if r["user_id"] == asker.id)
        with self.acting_as(user):
            r = self.client.post(f"{API}/me/follow-requests/{row['request_id']}/{verb}")
        self.assertEqual(r.status_code, 200, r.text)

    def decline(self, user=None, asker=None):
        self.answer(user or self.susie, asker or self.johnny, "reject")

    def accept(self, user=None, asker=None):
        self.answer(user or self.susie, asker or self.johnny, "accept")

    def block(self, blocker, blocked):
        with self.acting_as(blocker):
            return self.client.post(f"{API}/{blocked.id}/block")

    def unblock(self, blocker, blocked):
        with self.acting_as(blocker):
            return self.client.delete(f"{API}/{blocked.id}/block")

    # -- rows -----------------------------------------------------------------
    def follow_row(self, follower=None, following=None):
        self.db.expire_all()
        return self.db.query(Follow).filter_by(
            follower_id=(follower or self.johnny).id, following_id=(following or self.susie).id).first()

    def asks(self, follower=None, following=None):
        self.db.expire_all()
        return self.db.query(FollowAsk.asks).filter_by(
            follower_id=(follower or self.johnny).id, following_id=(following or self.susie).id).scalar()

    def block_row(self, blocker=None, blocked=None):
        self.db.expire_all()
        return self.db.query(UserBlock).filter_by(
            blocker_id=(blocker or self.susie).id, blocked_id=(blocked or self.johnny).id).first()

    # -- statements -----------------------------------------------------------
    @contextmanager
    def statements(self):
        """The SQL statements run inside the block, transaction control left out."""
        seen = []

        def tick(conn, cursor, statement, *a, **k):
            if not TRANSACTION_CONTROL.match(statement):
                seen.append(statement)
        sa_event.listen(self.engine, "before_cursor_execute", tick)
        try:
            yield seen
        finally:
            sa_event.remove(self.engine, "before_cursor_execute", tick)
