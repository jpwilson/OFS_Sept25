"""
Blocking (contract rules 8-13), GET /users/me/blocked, and the server before the owner
has run follow_asks_and_blocks.upgrade.sql (rule 7 of the data section): everything that
works today keeps working, asking again after a decline answers as today, and block and
unblock answer 503.

Susie blocks Johnny. Johnny is never told: his own request keeps looking as it did.

    cd backend && .venv/bin/python -m unittest tests.test_blocks -v
"""
import unittest
from datetime import datetime

from sqlalchemy import event as sa_event, text

from tests.follow_fixture import API, FollowCase
from tests.helpers import add_event, add_follow, add_user

from app.models.custom_group import CustomGroup, CustomGroupMember
from app.models.event_tag import EventTag
from app.models.follow import Follow
from app.models.user_mute import UserMute
from app.models.user_relationship import UserRelationship
from app.utils import follow_guard

NOT_READY = {"detail": "Blocking isn't ready yet. Try again later."}


class BlockTest(FollowCase):
    def mutes(self):
        self.db.expire_all()
        return self.db.query(UserMute).filter_by(muter_id=self.susie.id, muted_user_id=self.johnny.id).count()

    def test_rule_8_the_answer(self):
        r = self.block(self.susie, self.johnny)
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(r.json(), {"blocked": True, "muted": True, "message": "Blocked johnny"})

    def test_rule_8_self_and_unknown(self):
        self.assertEqual(self.block(self.susie, self.susie).status_code, 400)
        with self.acting_as(self.susie):
            self.assertEqual(self.client.post(f"{API}/99999/block").status_code, 404)

    def test_rule_8_request_shown_comes_from_his_request(self):
        cases = (("pending", "pending"), ("rejected", "rejected"), ("cancelled", None), ("accepted", None), (None, None))
        for status, shown in cases:
            with self.subTest(status=status):
                self.db.query(Follow).delete()
                self.db.execute(text("DELETE FROM user_blocks"))
                self.db.commit()
                if status:
                    add_follow(self.db, self.johnny, self.susie, status=status)
                    self.db.commit()
                self.block(self.susie, self.johnny)
                self.assertEqual(self.block_row().request_shown, shown)

    def test_rule_8_follows_go_both_ways_and_he_is_muted(self):
        add_follow(self.db, self.johnny, self.susie, status="accepted")
        add_follow(self.db, self.susie, self.johnny, status="pending")
        self.db.commit()
        self.block(self.susie, self.johnny)
        self.db.expire_all()
        self.assertEqual(self.db.query(Follow).count(), 0)
        self.assertEqual(self.mutes(), 1)

    def test_rule_8_an_existing_mute_is_not_doubled(self):
        self.db.add(UserMute(muter_id=self.susie.id, muted_user_id=self.johnny.id))
        self.db.commit()
        self.block(self.susie, self.johnny)
        self.assertEqual(self.mutes(), 1)

    def test_rule_8_custom_groups_tags_and_family_requests(self):
        db = self.db
        tom = add_user(db, "tom")
        her_group = CustomGroup(owner_id=self.susie.id, name="Cousins")
        his_group = CustomGroup(owner_id=self.johnny.id, name="Hikers")
        db.add_all([her_group, his_group])
        db.flush()
        db.add_all([CustomGroupMember(group_id=her_group.id, user_id=self.johnny.id),
                    CustomGroupMember(group_id=her_group.id, user_id=tom.id),
                    CustomGroupMember(group_id=his_group.id, user_id=self.susie.id)])
        her_story = add_event(db, self.susie, "Hers")
        his_story = add_event(db, self.johnny, "His")
        db.add_all([
            EventTag(event_id=her_story.id, tagged_user_id=self.johnny.id, tagged_by_id=self.susie.id, status="pending"),
            EventTag(event_id=his_story.id, tagged_user_id=self.susie.id, tagged_by_id=self.johnny.id, status="pending"),
            EventTag(event_id=his_story.id, tagged_user_id=tom.id, tagged_by_id=self.johnny.id, status="pending"),
            EventTag(event_id=her_story.id, tagged_user_id=self.johnny.id, tagged_by_id=self.susie.id,
                     status="accepted"),
        ])
        a, b = sorted([self.susie.id, self.johnny.id])
        db.add(UserRelationship(user_a_id=a, user_b_id=b, relationship_a_to_b="cousin",
                                relationship_b_to_a="cousin", status="pending", proposed_by_id=self.johnny.id))
        a2, b2 = sorted([self.susie.id, tom.id])
        db.add(UserRelationship(user_a_id=a2, user_b_id=b2, relationship_a_to_b="sibling",
                                relationship_b_to_a="sibling", status="pending", proposed_by_id=tom.id))
        db.commit()

        self.block(self.susie, self.johnny)
        db.expire_all()
        members = {(m.group_id, m.user_id) for m in db.query(CustomGroupMember)}
        self.assertEqual(members, {(her_group.id, tom.id)})
        tags = {(t.tagged_by_id, t.tagged_user_id, t.status) for t in db.query(EventTag)}
        self.assertEqual(tags, {(self.johnny.id, tom.id, "pending"), (self.susie.id, self.johnny.id, "accepted")})
        self.assertEqual([(r.user_a_id, r.user_b_id) for r in db.query(UserRelationship)], [(a2, b2)])

    def test_rule_8_accepted_family_links_stay(self):
        a, b = sorted([self.susie.id, self.johnny.id])
        self.db.add(UserRelationship(user_a_id=a, user_b_id=b, relationship_a_to_b="cousin",
                                     relationship_b_to_a="cousin", status="accepted"))
        self.db.commit()
        self.block(self.susie, self.johnny)
        self.db.expire_all()
        self.assertEqual(self.db.query(UserRelationship).count(), 1)

    def test_rule_8_blocking_again_changes_nothing(self):
        self.ask()
        first = self.block(self.susie, self.johnny).json()
        block = self.block_row()
        # Johnny asks to follow again after the block; a second block must not reset it
        self.withdraw()
        self.ask()
        self.assertEqual(self.block(self.susie, self.johnny).json(), first)
        self.db.expire_all()
        self.assertEqual(self.db.execute(text("SELECT count(*) FROM user_blocks")).scalar(), 1)
        again = self.block_row()
        self.assertEqual((again.id, again.created_at, again.request_shown), (block.id, block.created_at, "pending"))
        self.assertEqual(self.mutes(), 1)


class BlockedAskerTest(FollowCase):
    def test_rule_9_shown_pending_answers_as_a_pending_request(self):
        self.ask()
        self.block(self.susie, self.johnny)
        self.assertEqual(self.block_row().request_shown, "pending")
        asks = self.asks()
        r = self.ask()
        self.assertEqual(r.status_code, 200, r.text)
        # what an ordinary already-pending request answers
        self.assertEqual(r.json(), {"message": "Already following this user"})
        self.assertEqual(self.asks(), asks)
        self.assertIsNone(self.follow_row())

    def test_rule_9_asking_while_blocked_looks_like_a_normal_ask(self):
        self.ask()
        self.decline()
        self.block(self.susie, self.johnny)
        self.assertEqual(self.block_row().request_shown, "rejected")
        self.assertEqual(self.asks(), 1)
        r = self.ask()
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(r.json(), {"message": "Follow request sent to susie", "status": "pending", "asks_left": 3})
        self.assertEqual(self.block_row().request_shown, "pending")
        self.assertEqual(self.asks(), 2)
        self.assertIsNone(self.follow_row(), "no follow row")
        self.assertEqual(self.emails.call_count, 1, "only the first ask, before the block")
        with self.acting_as(self.susie):
            counts = self.client.get(f"{API}/me/notification-counts").json()
        self.assertEqual((counts["follow_requests"], counts["follow_requests_muted"]), (0, 0))
        self.assertEqual(self.requests_to(self.susie), [])

    def test_rule_9_the_limit_still_holds(self):
        for _ in range(4):
            self.ask()
            self.decline()
        self.block(self.susie, self.johnny)
        self.assertEqual(self.ask().json()["asks_left"], 0)
        self.withdraw()
        r = self.ask()
        self.assertEqual(r.status_code, 409)
        self.assertEqual(r.json(), {"detail": "You can't ask to follow Susie again."})
        self.assertIsNone(self.block_row().request_shown)

    def test_rule_9_withdrawing_clears_the_shown_request(self):
        self.ask()
        self.block(self.susie, self.johnny)
        self.assertEqual(self.withdraw().json(), {"message": "Unfollowed susie"})
        self.assertIsNone(self.block_row().request_shown)
        self.assertEqual(self.is_following()["status"], None)
        self.assertEqual(self.withdraw().json(), {"message": "Not following this user"})

    def test_rule_10_she_cannot_ask_to_follow_him(self):
        self.block(self.susie, self.johnny)
        with self.acting_as(self.susie):
            r = self.ask("johnny")
            self.assertEqual(r.status_code, 409)
            self.assertEqual(r.json(), {"detail": "Unblock Johnny Hart first."})
            self.assertEqual(self.is_following("johnny")["blocked"], True)
        self.assertIsNone(self.follow_row(self.susie, self.johnny))

    def test_rule_11_unblocking_clears_the_count_and_brings_nothing_back(self):
        add_follow(self.db, self.johnny, self.susie, status="accepted")
        add_follow(self.db, self.susie, self.johnny, status="accepted")
        self.db.commit()
        self.block(self.susie, self.johnny)
        self.withdraw()
        self.ask()
        self.assertIsNotNone(self.asks())
        r = self.unblock(self.susie, self.johnny)
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(r.json(), {"blocked": False, "message": "User unblocked"})
        self.assertIsNone(self.block_row())
        self.assertIsNone(self.asks())
        self.db.expire_all()
        self.assertEqual(self.db.query(Follow).count(), 0)
        self.assertEqual(self.db.query(UserMute).filter_by(muter_id=self.susie.id).count(), 1, "the mute stays")
        # not blocked any more: the same answer
        self.assertEqual(self.unblock(self.susie, self.johnny).json(), r.json())
        # Johnny may ask again, five fresh asks
        self.assertEqual(self.is_following(), {"is_following": False, "status": None, "asks_left": 5,
                                               "blocked": False})
        self.assertEqual(self.ask().json()["asks_left"], 4)
        self.assertEqual(self.follow_row().status, "pending")

    def test_rule_12_a_blocked_member_cannot_tag_her(self):
        tom = add_user(self.db, "tom")
        story = add_event(self.db, self.johnny, "His")
        self.db.commit()
        self.block(self.susie, self.johnny)
        r = self.client.post(f"/api/v1/events/{story.id}/tags",
                             json={"tags": [{"user_id": self.susie.id}, {"user_id": tom.id}]})
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual([t["tagged_user_id"] for t in r.json()], [tom.id])
        self.db.expire_all()
        self.assertEqual({t.tagged_user_id for t in self.db.query(EventTag)}, {tom.id})

    def test_rule_12_she_can_still_tag_him(self):
        story = add_event(self.db, self.susie, "Hers")
        self.db.commit()
        self.block(self.susie, self.johnny)
        with self.acting_as(self.susie):
            r = self.client.post(f"/api/v1/events/{story.id}/tags", json={"tags": [{"user_id": self.johnny.id}]})
        self.assertEqual([t["tagged_user_id"] for t in r.json()], [self.johnny.id])


class WhatHeSeesTest(FollowCase):
    def setUp(self):
        super().setUp()
        self.ask()
        self.block(self.susie, self.johnny)

    def test_rule_13_her_profile_loads(self):
        r = self.client.get(f"{API}/susie")
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(r.json()["username"], "susie")

    def test_rule_13_is_following_shows_his_request(self):
        self.assertEqual(self.is_following(), {"is_following": False, "status": "pending", "asks_left": 4,
                                               "blocked": False})
        self.withdraw()
        self.assertEqual(self.is_following()["status"], None)

    def test_rule_13_a_declined_request_still_looks_declined(self):
        self.unblock(self.susie, self.johnny)
        self.ask()
        self.decline()
        self.block(self.susie, self.johnny)
        self.assertEqual(self.is_following(), {"is_following": False, "status": "rejected", "asks_left": 4,
                                               "blocked": False})

    def test_rule_13_his_sent_list_still_has_her(self):
        r = self.client.get(f"{API}/me/follow-requests/sent")
        self.assertEqual(r.status_code, 200, r.text)
        rows = r.json()
        self.assertEqual([row["username"] for row in rows], ["susie"])
        self.assertEqual(set(rows[0]), {"request_id", "user_id", "username", "full_name", "avatar_url", "created_at"})
        self.assertEqual(rows[0]["user_id"], self.susie.id)
        self.withdraw()
        self.assertEqual(self.client.get(f"{API}/me/follow-requests/sent").json(), [])

    def test_rule_13_her_stories_say_his_request_is_pending(self):
        story = add_event(self.db, self.susie, "For followers", privacy_level="followers")
        self.db.commit()
        from app.main import app
        from app.core.deps import get_current_user_optional
        app.dependency_overrides[get_current_user_optional] = lambda: self.johnny
        r = self.client.get(f"/api/v1/events/{story.id}")
        self.assertEqual(r.status_code, 403, r.text)
        self.assertTrue(r.json()["detail"]["follow_request_pending"])
        self.withdraw()
        self.assertFalse(self.client.get(f"/api/v1/events/{story.id}").json()["detail"]["follow_request_pending"])

    def test_he_can_block_her_too(self):
        self.assertEqual(self.block(self.johnny, self.susie).status_code, 200)
        self.assertEqual(self.is_following(), {"is_following": False, "status": "pending", "asks_left": 4,
                                               "blocked": True})


class BlockedListTest(FollowCase):
    def test_newest_first(self):
        tom = add_user(self.db, "tom", full_name="Tom Hart", avatar_url="https://x/tom.jpg")
        self.db.commit()
        self.block(self.susie, self.johnny)
        self.block(self.susie, tom)
        self.db.execute(text("UPDATE user_blocks SET created_at = :t WHERE blocked_id = :id"),
                        {"t": datetime(2026, 1, 1), "id": self.johnny.id})
        self.db.commit()
        with self.acting_as(self.susie):
            rows = self.client.get(f"{API}/me/blocked").json()
        self.assertEqual([r["username"] for r in rows], ["tom", "johnny"])
        self.assertEqual(set(rows[0]), {"id", "username", "full_name", "avatar_url", "blocked_at"})
        self.assertEqual((rows[0]["id"], rows[0]["full_name"], rows[0]["avatar_url"]),
                         (tom.id, "Tom Hart", "https://x/tom.jpg"))
        # the muted list holds both too
        with self.acting_as(self.susie):
            muted = {r["username"] for r in self.client.get(f"{API}/me/muted").json()}
        self.assertEqual(muted, {"tom", "johnny"})
        self.assertEqual(self.client.get(f"{API}/me/blocked").json(), [], "Johnny blocked nobody")


class BeforeTheSqlIsRunTest(FollowCase):
    """follow_asks and user_blocks do not exist: everything answers as it did before."""
    tables_ready = False

    def test_the_tables_really_are_missing(self):
        with self.assertRaises(Exception):
            self.db.execute(text("SELECT 1 FROM follow_asks"))
        self.db.rollback()

    def test_asking_withdrawing_and_asking_again(self):
        r = self.ask()
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(r.json(), {"message": "Follow request sent to susie", "status": "pending", "asks_left": None})
        self.assertEqual(self.emails.call_count, 1)
        self.assertEqual(self.is_following(), {"is_following": False, "status": "pending", "asks_left": None,
                                               "blocked": False})
        self.assertEqual(self.ask().json(), {"message": "Already following this user"})
        self.assertEqual(self.withdraw().json(), {"message": "Unfollowed susie"})
        self.assertEqual(self.follow_row().status, "cancelled")
        self.assertEqual(self.is_following(), {"is_following": False, "status": None, "asks_left": None,
                                               "blocked": False})
        self.assertEqual(self.ask().json()["status"], "pending")
        self.assertEqual(self.emails.call_count, 1, "the one-a-day rule as today")

    def test_a_decline_then_asking_again_answers_as_today(self):
        self.ask()
        self.decline()
        self.assertEqual(self.ask().json(), {"message": "Already following this user"})
        self.assertEqual(self.follow_row().status, "rejected")
        self.assertEqual(self.is_following(), {"is_following": False, "status": "rejected", "asks_left": None,
                                               "blocked": False})

    def test_requests_counts_accept_and_mute(self):
        tom = add_user(self.db, "tom")
        add_follow(self.db, tom, self.susie, status="pending")
        self.db.add(UserMute(muter_id=self.susie.id, muted_user_id=tom.id))
        self.db.commit()
        self.ask()
        with self.acting_as(self.susie):
            rows = self.client.get(f"{API}/me/follow-requests").json()
            self.assertEqual([(r["username"], r["muted"], r["ask_number"]) for r in rows],
                             [("johnny", False, None), ("tom", True, None)])
            counts = self.client.get(f"{API}/me/notification-counts").json()
            self.assertEqual((counts["follow_requests"], counts["follow_requests_muted"], counts["total"]), (1, 1, 1))
            self.assertEqual(self.client.get(f"{API}/me/follow-requests/count").json(), {"count": 1})
            self.assertEqual(self.client.get(f"{API}/me/follow-requests/sent").json(), [])
            self.assertEqual(self.client.delete(f"{API}/{tom.id}/mute").json()["muted"], False)
            self.assertEqual(self.client.post(f"{API}/{tom.id}/mute").json()["muted"], True)
        self.accept()
        self.assertEqual(self.follow_row().status, "accepted")
        self.assertTrue(self.is_following()["is_following"])
        self.assertEqual(self.client.get(f"{API}/me/follow-requests/sent").json(), [])
        self.assertEqual(self.withdraw().json(), {"message": "Unfollowed susie"})
        self.assertIsNone(self.follow_row())

    def test_block_and_unblock_answer_503(self):
        add_follow(self.db, self.johnny, self.susie, status="accepted")
        self.db.commit()
        r = self.block(self.susie, self.johnny)
        self.assertEqual(r.status_code, 503)
        self.assertEqual(r.json(), NOT_READY)
        self.assertEqual(self.follow_row().status, "accepted", "nothing changed")
        self.assertEqual(self.db.query(UserMute).count(), 0)
        r = self.unblock(self.susie, self.johnny)
        self.assertEqual(r.status_code, 503)
        self.assertEqual(r.json(), NOT_READY)
        with self.acting_as(self.susie):
            self.assertEqual(self.client.get(f"{API}/me/blocked").json(), [])

    def test_tags_and_stories_fail_open(self):
        story = add_event(self.db, self.johnny, "His")
        hers = add_event(self.db, self.susie, "For followers", privacy_level="followers")
        self.db.commit()
        r = self.client.post(f"/api/v1/events/{story.id}/tags", json={"tags": [{"user_id": self.susie.id}]})
        self.assertEqual([t["tagged_user_id"] for t in r.json()], [self.susie.id])
        from app.main import app
        from app.core.deps import get_current_user_optional
        app.dependency_overrides[get_current_user_optional] = lambda: self.johnny
        r = self.client.get(f"/api/v1/events/{hers.id}")
        self.assertEqual(r.status_code, 403)
        self.assertFalse(r.json()["detail"]["follow_request_pending"])

    def test_the_session_still_works_after_a_guarded_failure(self):
        # an unsaved change made before the guarded call survives it and is committed
        self.db.add(Follow(follower_id=self.johnny.id, following_id=self.susie.id, status="pending"))
        state = follow_guard.pair_state(self.db, self.johnny.id, self.susie.id)
        self.assertFalse(state.available)
        self.assertIsNone(follow_guard.asks_used(state, None))
        self.assertFalse(follow_guard.record_ask(self.db, self.johnny.id, self.susie.id, 1))
        self.assertEqual(follow_guard.blocked_people(self.db, self.susie.id), [])
        with self.assertRaises(follow_guard.TablesMissing):
            follow_guard.find_block(self.db, self.susie.id, self.johnny.id)
        self.assertEqual(self.db.query(Follow).count(), 1)
        self.db.commit()
        self.db.expire_all()
        self.assertEqual(self.follow_row().status, "pending")
        self.assertFalse(follow_guard._tables_ready)


class GuardTest(FollowCase):
    def test_once_a_call_succeeds_the_savepoint_is_skipped(self):
        seen = []

        def tick(conn, cursor, statement, *a, **k):
            if statement.lstrip().upper().startswith("SAVEPOINT"):
                seen.append(statement)
        sa_event.listen(self.engine, "before_cursor_execute", tick)
        try:
            follow_guard.pair_state(self.db, self.johnny.id, self.susie.id)
            self.assertEqual(len(seen), 1)
            self.assertTrue(follow_guard._tables_ready)
            follow_guard.pair_state(self.db, self.johnny.id, self.susie.id)
            self.assertEqual(len(seen), 1)
        finally:
            sa_event.remove(self.engine, "before_cursor_execute", tick)


if __name__ == "__main__":
    unittest.main()
