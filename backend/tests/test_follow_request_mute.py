"""
Mute and follow requests (contract rule 7, and rule 14 for the counts route).

A muted person's pending request is left out of the bell (follow_requests, total and
/follow-requests/count), counted in follow_requests_muted, sends no email, and is still
listed by GET /users/me/follow-requests, after the others, with muted: true. The counts
route runs as many queries as before this change and never reads the new tables.

    cd backend && .venv/bin/python -m unittest tests.test_follow_request_mute -v
"""
import unittest
from datetime import datetime, timedelta

from tests.follow_fixture import API, NEW_TABLES, FollowCase
from tests.helpers import add_event, add_follow, add_user

from app.models.follow import Follow
from app.models.user_mute import UserMute

COUNTS = f"{API}/me/notification-counts"
COUNT = f"{API}/me/follow-requests/count"

# GET /users/me/notification-counts ran this many statements before this change
# (measured on commit 0ad193b): follows, tag requests, profile claims, family-tree
# requests; one more with activity_since.
COUNTS_QUERIES_BEFORE = 4


class MutedRequestsTest(FollowCase):
    def setUp(self):
        super().setUp()
        db = self.db
        now = datetime.utcnow()
        self.rory = add_user(db, "rory", full_name="Rory Quinn")
        self.ann = add_user(db, "ann", full_name="Ann Lee")
        # Rory asked most recently but is muted, twice over (user_mutes has no unique key)
        add_follow(db, self.johnny, self.susie, status="pending", created_at=now - timedelta(days=2))
        add_follow(db, self.ann, self.susie, status="pending", created_at=now - timedelta(days=1))
        add_follow(db, self.rory, self.susie, status="pending", created_at=now)
        db.add(UserMute(muter_id=self.susie.id, muted_user_id=self.rory.id))
        db.add(UserMute(muter_id=self.susie.id, muted_user_id=self.rory.id))
        db.commit()
        self.me = self.susie

    def get(self, path, **params):
        r = self.client.get(path, params=params)
        self.assertEqual(r.status_code, 200, r.text)
        return r.json()

    def test_the_bell_leaves_muted_askers_out(self):
        counts = self.get(COUNTS)
        self.assertEqual(counts["follow_requests"], 2)
        self.assertEqual(counts["follow_requests_muted"], 1)
        self.assertEqual(counts["total"], 2)
        self.assertEqual(self.get(COUNT), {"count": 2})

    def test_the_list_keeps_muted_askers_last_with_the_flag(self):
        rows = self.get(f"{API}/me/follow-requests")
        self.assertEqual([r["username"] for r in rows], ["ann", "johnny", "rory"])
        self.assertEqual([r["muted"] for r in rows], [False, False, True])
        self.assertEqual(set(rows[0]), {"request_id", "user_id", "username", "full_name", "avatar_url",
                                        "created_at", "muted", "ask_number"})

    def test_ask_number_is_the_pairs_count(self):
        with self.acting_as(self.johnny):
            self.client.delete(f"{API}/susie/follow")
            self.client.post(f"{API}/susie/follow")
        rows = {r["username"]: r for r in self.get(f"{API}/me/follow-requests")}
        self.assertEqual(rows["johnny"]["ask_number"], 2)
        self.assertEqual(rows["ann"]["ask_number"], 1, "a pending request with no count is the first ask")

    def test_muted_asker_sends_no_email(self):
        self.db.query(UserMute).delete()
        self.db.add(UserMute(muter_id=self.susie.id, muted_user_id=self.johnny.id))
        self.db.commit()
        with self.acting_as(self.johnny):
            self.client.delete(f"{API}/susie/follow")
            self.db.query(Follow).filter_by(follower_id=self.johnny.id).update(
                {"created_at": datetime.utcnow() - timedelta(days=3)})
            self.db.commit()
            self.assertEqual(self.client.post(f"{API}/susie/follow").status_code, 200)
        self.assertEqual(self.emails.call_count, 0)
        counts = self.get(COUNTS)
        self.assertEqual((counts["follow_requests"], counts["follow_requests_muted"]), (2, 1))

    def test_unmuting_brings_the_request_back_to_the_bell(self):
        self.client.delete(f"{API}/{self.rory.id}/mute")  # removes one of the two rows
        self.assertEqual(self.get(COUNTS)["follow_requests"], 2, "still muted by the other row")
        self.client.delete(f"{API}/{self.rory.id}/mute")
        counts = self.get(COUNTS)
        self.assertEqual((counts["follow_requests"], counts["follow_requests_muted"], counts["total"]), (3, 0, 3))

    def test_the_counts_route_runs_as_many_queries_as_before(self):
        def run(**params):
            self.db.commit()
            self.db.refresh(self.susie)  # as get_current_user hands it over: loaded, not expired
            with self.statements() as seen:
                self.get(COUNTS, **params)
            return seen

        with_mutes = run()
        self.assertEqual(len(with_mutes), COUNTS_QUERIES_BEFORE, with_mutes)
        self.db.query(UserMute).delete()
        self.assertEqual(len(run()), COUNTS_QUERIES_BEFORE, "the same with nobody muted")
        since = (datetime.utcnow() - timedelta(days=1)).isoformat() + "Z"
        self.assertEqual(len(run(activity_since=since)), COUNTS_QUERIES_BEFORE + 1)
        for statement in with_mutes:
            self.assertNotRegex(statement, NEW_TABLES)

    def test_the_feed_never_reads_the_new_tables(self):
        add_event(self.db, self.ann, "Ann's day")
        add_follow(self.db, self.susie, self.ann)
        self.db.commit()
        self.db.refresh(self.susie)
        from app.main import app
        from app.core.deps import get_current_user_optional
        app.dependency_overrides[get_current_user_optional] = lambda: self.susie
        with self.statements() as seen:
            r = self.client.get("/api/v1/events")
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual([e["title"] for e in r.json()], ["Ann's day"])
        self.assertTrue(any("user_mutes" in s for s in seen), "the feed ran as Susie")
        for statement in seen:
            self.assertNotRegex(statement, NEW_TABLES)


class MutedAskerSeesNoChangeTest(FollowCase):
    def test_a_muted_asker_sees_no_change(self):
        self.ask()
        before = self.is_following()
        sent_before = self.client.get(f"{API}/me/follow-requests/sent").json()
        with self.acting_as(self.susie):
            self.client.post(f"{API}/{self.johnny.id}/mute")
        self.assertEqual(self.is_following(), before)
        self.assertEqual(self.client.get(f"{API}/me/follow-requests/sent").json(), sent_before)
        self.assertEqual(self.ask().json(), {"message": "Already following this user"})


if __name__ == "__main__":
    unittest.main()
