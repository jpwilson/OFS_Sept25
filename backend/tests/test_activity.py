"""
GET /api/v1/users/me/activity, and notification-counts?activity_since= (the bell).

Activity is what other people did on the member's stories: comments, replies to the
member's comments, likes, photo comments and photo likes, and new followers. Never
the member's own actions, never anyone they muted, only published stories that are
not in the trash, the last 60 days, newest first. A reply shows only while the
member may still open its story, and each row is one item. The counts route keeps
its fields, adds relationship_requests (into total) and, with activity_since, the
activity count capped at 99 (not in total).

    cd backend && .venv/bin/python -m unittest tests.test_activity -v
"""
import unittest
from datetime import datetime, timedelta

from fastapi.testclient import TestClient
from sqlalchemy import event as sa_event

from tests.helpers import make_session, add_user, add_event, add_follow

from app.core.database import get_db
from app.core.deps import get_current_user
from app.models.comment import Comment
from app.models.event_image import EventImage
from app.models.like import Like
from app.models.media_comment import MediaComment
from app.models.media_like import MediaLike
from app.models.user_mute import UserMute
from app.models.user_relationship import UserRelationship

ACTIVITY = "/api/v1/users/me/activity"
COUNTS = "/api/v1/users/me/notification-counts"


class Base(unittest.TestCase):
    def setUp(self):
        from app.main import app
        db = self.db = make_session()
        self.now = datetime.utcnow()
        self.me = add_user(db, "maya", full_name="Maya Hartley")
        self.ruth = add_user(db, "ruth", full_name="Ruth Hartley", avatar_url="https://x/ruth.jpg")
        self.tom = add_user(db, "tom", full_name="Tom Hartley")
        self.sam = add_user(db, "sam", full_name=None, display_name="Sam")
        self.muted = add_user(db, "muted", full_name="Muted Person")
        db.add(UserMute(muter_id=self.me.id, muted_user_id=self.muted.id))
        self.story = add_event(db, self.me, "Seven days in the Tetons", slug="seven-days",
                               cover_image_url="https://x/cover.jpg")
        self.photo = self.image(self.story)
        db.commit()

        app.dependency_overrides[get_db] = lambda: db
        app.dependency_overrides[get_current_user] = lambda: self.me
        self.addCleanup(app.dependency_overrides.clear)
        self.client = TestClient(app, raise_server_exceptions=False)

    def tearDown(self):
        self.db.close()

    # -- rows -------------------------------------------------------------
    def ago(self, minutes=0, days=0):
        return self.now - timedelta(minutes=minutes, days=days)

    def add(self, row):
        self.db.add(row)
        self.db.flush()
        return row

    def image(self, story):
        return self.add(EventImage(event_id=story.id, image_url="https://x/p.jpg"))

    def comment(self, who, story, at, parent=None, content="Lovely"):
        return self.add(Comment(event_id=story.id, author_id=who.id, content=content, created_at=at,
                                parent_id=parent.id if parent else None, depth=1 if parent else 0))

    def like(self, who, story, at):
        return self.add(Like(event_id=story.id, user_id=who.id, created_at=at))

    def photo_comment(self, who, image, at, content="What a view"):
        return self.add(MediaComment(event_image_id=image.id, author_id=who.id, content=content, created_at=at))

    def photo_like(self, who, image, at):
        return self.add(MediaLike(event_image_id=image.id, user_id=who.id, reaction_type="heart", created_at=at))

    def follow(self, who, at, status="accepted"):
        f = add_follow(self.db, who, self.me, status=status)
        f.created_at = at
        self.db.flush()
        return f

    # -- asking -----------------------------------------------------------
    def items(self, **params):
        self.db.commit()
        r = self.client.get(ACTIVITY, params=params)
        self.assertEqual(r.status_code, 200, r.text)
        return r.json()["items"]

    def ids(self, **params):
        return [i["id"] for i in self.items(**params)]

    def counts(self, **params):
        self.db.commit()
        r = self.client.get(COUNTS, params=params)
        self.assertEqual(r.status_code, 200, r.text)
        return r.json()


class EveryKindTest(Base):
    def test_each_kind_arrives_in_the_contract_shape(self):
        mine = self.comment(self.me, self.story, self.ago(60))
        c = self.comment(self.ruth, self.story, self.ago(10), content="I have read this three times.")
        rep = self.comment(self.tom, self.story, self.ago(9), parent=mine, content="Me too")
        lk = self.like(self.ruth, self.story, self.ago(8))
        pc = self.photo_comment(self.tom, self.photo, self.ago(7))
        pl = self.photo_like(self.ruth, self.photo, self.ago(6))
        f = self.follow(self.sam, self.ago(5))

        items = self.items()
        self.assertEqual([i["id"] for i in items], [
            f"follow:{f.id}", f"photo_like:{pl.id}", f"photo_comment:{pc.id}",
            f"like:{lk.id}", f"reply:{rep.id}", f"comment:{c.id}",
        ])
        by = {i["kind"]: i for i in items}
        story = {"id": self.story.id, "slug": "seven-days", "title": "Seven days in the Tetons",
                 "cover_image_url": "https://x/cover.jpg"}
        ruth = {"id": self.ruth.id, "username": "ruth", "full_name": "Ruth Hartley",
                "avatar_url": "https://x/ruth.jpg"}

        self.assertEqual(by["comment"], {
            "id": f"comment:{c.id}", "kind": "comment", "at": c.created_at.isoformat() + "Z",
            "actor": ruth, "event": story,
            "comment": {"id": c.id, "excerpt": "I have read this three times."}, "image_id": None,
        })
        self.assertEqual(by["reply"]["comment"], {"id": rep.id, "excerpt": "Me too"})
        self.assertEqual(by["reply"]["image_id"], None)
        self.assertEqual(by["like"]["comment"], None)
        self.assertEqual(by["like"]["event"], story)
        self.assertEqual(by["photo_comment"]["image_id"], self.photo.id)
        self.assertEqual(by["photo_comment"]["comment"], {"id": pc.id, "excerpt": "What a view"})
        self.assertEqual(by["photo_like"]["image_id"], self.photo.id)
        self.assertEqual(by["photo_like"]["comment"], None)
        self.assertEqual(by["follow"]["event"], None)
        self.assertEqual(by["follow"]["comment"], None)
        self.assertEqual(by["follow"]["image_id"], None)
        self.assertEqual(by["follow"]["actor"]["full_name"], "Sam", "falls back to the display name")
        for i in items:
            self.assertEqual(set(i), {"id", "kind", "at", "actor", "event", "comment", "image_id"})
            self.assertTrue(i["at"].endswith("Z"), i["at"])
            datetime.fromisoformat(i["at"][:-1])

    def test_a_long_comment_is_cut_to_140_characters_with_an_ellipsis(self):
        self.comment(self.ruth, self.story, self.ago(1), content="word\n\n  " + "a" * 200)
        self.comment(self.tom, self.story, self.ago(2), content="x" * 140)
        cut, exact = [i["comment"]["excerpt"] for i in self.items()]
        self.assertEqual(cut, ("word " + "a" * 200)[:140] + "…")
        self.assertEqual(exact, "x" * 140)

    def test_nothing_yet_is_an_empty_list(self):
        r = self.client.get(ACTIVITY)
        self.assertEqual(r.json(), {"items": [], "has_more": False})


class RulesTest(Base):
    def test_never_my_own_actions(self):
        mine = self.comment(self.me, self.story, self.ago(5))
        self.comment(self.me, self.story, self.ago(4), parent=mine)
        self.like(self.me, self.story, self.ago(3))
        self.photo_comment(self.me, self.photo, self.ago(2))
        self.photo_like(self.me, self.photo, self.ago(1))
        self.assertEqual(self.items(), [])

    def test_never_anyone_i_muted(self):
        mine = self.comment(self.me, self.story, self.ago(9))
        self.comment(self.muted, self.story, self.ago(5))
        self.comment(self.muted, self.story, self.ago(4), parent=mine)
        self.like(self.muted, self.story, self.ago(3))
        self.photo_comment(self.muted, self.photo, self.ago(2))
        self.photo_like(self.muted, self.photo, self.ago(1))
        self.follow(self.muted, self.ago(1))
        self.assertEqual(self.items(), [])
        # the same rows from someone not muted do appear
        self.db.query(UserMute).delete()
        self.assertEqual(len(self.items()), 6)

    def test_only_published_stories_not_in_the_trash(self):
        for story in (add_event(self.db, self.me, "Draft", is_published=False),
                      add_event(self.db, self.me, "Binned", is_deleted=True)):
            self.comment(self.ruth, story, self.ago(5))
            self.like(self.ruth, story, self.ago(4))
            image = self.image(story)
            self.photo_comment(self.ruth, image, self.ago(3))
            self.photo_like(self.ruth, image, self.ago(2))
        theirs = add_event(self.db, self.tom, "Tom's binned", is_deleted=True)
        mine = self.comment(self.me, theirs, self.ago(9))
        self.comment(self.tom, theirs, self.ago(1), parent=mine)
        self.assertEqual(self.items(), [])

    def test_a_reply_only_where_i_may_still_open_the_story(self):
        followers = add_event(self.db, self.tom, "For followers", privacy_level="followers")
        private = add_event(self.db, self.tom, "Now private", privacy_level="private")
        my_on_followers = self.comment(self.me, followers, self.ago(10))
        my_on_private = self.comment(self.me, private, self.ago(10))
        on_followers = self.comment(self.tom, followers, self.ago(2), parent=my_on_followers)
        self.comment(self.tom, private, self.ago(1), parent=my_on_private)
        # I no longer follow Tom, so his followers story is closed to me
        self.assertEqual(self.items(), [])
        add_follow(self.db, self.me, self.tom)
        self.assertEqual(self.ids(), [f"reply:{on_followers.id}"])
        # an author whose plan lapsed: their stories cannot be opened
        self.tom.subscription_tier, self.tom.subscription_status = "free", "expired"
        self.assertEqual(self.items(), [])

    def test_a_reply_to_me_on_a_public_story_of_someone_else(self):
        public = add_event(self.db, self.tom, "Tom's public")
        mine = self.comment(self.me, public, self.ago(10))
        rep = self.comment(self.ruth, public, self.ago(1), parent=mine)
        self.comment(self.ruth, public, self.ago(1))  # not to me, not my story
        self.assertEqual(self.ids(), [f"reply:{rep.id}"])

    def test_one_item_per_row(self):
        mine = self.comment(self.me, self.story, self.ago(10))
        toms = self.comment(self.tom, self.story, self.ago(9))
        to_me = self.comment(self.ruth, self.story, self.ago(2), parent=mine)
        to_tom = self.comment(self.ruth, self.story, self.ago(1), parent=toms)
        self.assertEqual(self.ids(), [f"comment:{to_tom.id}", f"reply:{to_me.id}", f"comment:{toms.id}"])

    def test_only_accepted_followers(self):
        self.follow(self.ruth, self.ago(3), status="pending")
        self.follow(self.tom, self.ago(2), status="rejected")
        f = self.follow(self.sam, self.ago(1))
        add_follow(self.db, self.me, self.ruth)  # me following someone is not activity
        self.assertEqual(self.ids(), [f"follow:{f.id}"])

    def test_the_last_60_days(self):
        inside = self.comment(self.ruth, self.story, self.ago(days=59))
        self.comment(self.ruth, self.story, self.ago(days=61))
        self.like(self.tom, self.story, self.ago(days=61))
        self.follow(self.sam, self.ago(days=61))
        r = self.client.get(ACTIVITY)
        self.assertEqual(r.json()["has_more"], False)
        self.assertEqual(self.ids(), [f"comment:{inside.id}"])


class PagingTest(Base):
    def setUp(self):
        super().setUp()
        # five items across kinds, a minute apart, with microseconds
        t = self.ago(30).replace(microsecond=123456)
        self.rows = [
            f"comment:{self.comment(self.ruth, self.story, t + timedelta(minutes=5)).id}",
            f"like:{self.like(self.tom, self.story, t + timedelta(minutes=4)).id}",
            f"photo_like:{self.photo_like(self.ruth, self.photo, t + timedelta(minutes=3)).id}",
            f"follow:{self.follow(self.sam, t + timedelta(minutes=2)).id}",
            f"like:{self.like(self.ruth, self.story, t + timedelta(minutes=1)).id}",
        ]

    def page(self, **params):
        self.db.commit()
        r = self.client.get(ACTIVITY, params=params)
        self.assertEqual(r.status_code, 200, r.text)
        return r.json()

    def test_limit_before_and_has_more_walk_every_item_once(self):
        seen, before = [], None
        for expect_more in (True, True, False):
            body = self.page(limit=2, **({"before": before} if before else {}))
            self.assertEqual(body["has_more"], expect_more)
            seen += [i["id"] for i in body["items"]]
            before = body["items"][-1]["at"]
        self.assertEqual(seen, self.rows)

    def test_has_more_is_false_when_the_page_holds_everything(self):
        self.assertEqual(self.page(limit=5)["has_more"], False)
        self.assertEqual(self.page(limit=4)["has_more"], True)
        self.assertEqual(len(self.page()["items"]), 5, "default limit is 40")

    def test_before_is_strictly_older_and_takes_any_offset(self):
        at = self.page()["items"][1]["at"]  # the like
        self.assertEqual([i["id"] for i in self.page(before=at)["items"]], self.rows[2:])
        # the same instant written with an offset
        naive = datetime.fromisoformat(at[:-1])
        shifted = (naive + timedelta(hours=2)).isoformat() + "+02:00"
        self.assertEqual([i["id"] for i in self.page(before=shifted)["items"]], self.rows[2:])

    def test_bad_parameters_answer_422(self):
        for params in ({"limit": 0}, {"limit": 101}, {"limit": "many"}, {"before": "yesterday"},
                       {"before": "2026-13-01T00:00:00Z"}):
            self.assertEqual(self.client.get(ACTIVITY, params=params).status_code, 422, params)
        self.assertEqual(self.client.get(ACTIVITY, params={"limit": 100}).status_code, 200)
        self.assertEqual(self.client.get(ACTIVITY, params={"limit": 1}).status_code, 200)


class QueryCountTest(Base):
    def count_queries(self, path, **params):
        self.db.commit()
        self.db.refresh(self.me)  # as get_current_user hands it over: loaded, not expired
        n = [0]

        def tick(*a, **k):
            n[0] += 1
        engine = self.db.get_bind()
        sa_event.listen(engine, "before_cursor_execute", tick)
        try:
            r = self.client.get(path, params=params)
        finally:
            sa_event.remove(engine, "before_cursor_execute", tick)
        self.assertEqual(r.status_code, 200, r.text)
        return n[0]

    def fill(self, n):
        for k in range(n):
            mine = self.comment(self.me, add_event(self.db, self.tom, f"T{k}"), self.ago(500))
            self.comment(self.ruth, self.story, self.ago(k))
            self.comment(self.tom, mine.event, self.ago(k), parent=mine)
            self.like(self.tom, self.story, self.ago(k))
            self.photo_comment(self.ruth, self.photo, self.ago(k))
            self.photo_like(self.tom, self.image(self.story), self.ago(k))

    def test_the_list_makes_six_queries_however_much_there_is(self):
        self.assertEqual(self.count_queries(ACTIVITY), 6)
        self.fill(12)
        self.assertEqual(self.count_queries(ACTIVITY), 6)
        self.assertEqual(len(self.items(limit=100)), 60)

    def test_the_activity_count_is_one_query(self):
        since = self.ago(days=1).isoformat() + "Z"
        before = self.count_queries(COUNTS)
        self.fill(12)
        self.assertEqual(self.count_queries(COUNTS), before, "the counts do not grow with activity")
        self.assertEqual(self.count_queries(COUNTS, activity_since=since), before + 1)


class CountsTest(Base):
    def test_without_activity_since_the_fields_are_as_before_plus_relationship_requests(self):
        self.like(self.ruth, self.story, self.ago(1))
        body = self.counts()
        self.assertEqual(body, {"total": 0, "follow_requests": 0, "follow_requests_muted": 0,
                                "tag_requests": 0, "profile_claims": 0, "relationship_requests": 0})

    def test_relationship_requests_waiting_for_me_join_total(self):
        def rel(other, proposer, status="pending"):
            a, b = sorted([self.me.id, other.id])
            self.add(UserRelationship(user_a_id=a, user_b_id=b, relationship_a_to_b="cousin",
                                      relationship_b_to_a="cousin", status=status,
                                      proposed_by_id=proposer.id))
        rel(self.ruth, self.ruth)                 # waiting for me
        rel(self.tom, self.me)                    # I sent it: not waiting for me
        rel(self.sam, self.sam, status="accepted")
        self.follow(self.tom, self.ago(1), status="pending")
        body = self.counts()
        self.assertEqual(body["relationship_requests"], 1)
        self.assertEqual(body["follow_requests"], 1)
        self.assertEqual(body["total"], 2)
        self.assertNotIn("activity", body)

    def test_activity_counts_items_newer_than_activity_since_by_the_same_rules(self):
        self.comment(self.ruth, self.story, self.ago(minutes=120))   # before the visit
        seen = self.ago(minutes=60)
        self.comment(self.ruth, self.story, self.ago(minutes=30))
        self.like(self.tom, self.story, self.ago(minutes=20))
        self.photo_like(self.ruth, self.photo, self.ago(minutes=10))
        self.follow(self.sam, self.ago(minutes=5))
        self.like(self.me, self.story, self.ago(minutes=5))           # mine
        self.like(self.muted, self.story, self.ago(minutes=5))        # muted
        self.like(self.ruth, add_event(self.db, self.me, "Draft", is_published=False), self.ago(minutes=5))
        self.follow(self.tom, self.ago(minutes=5), status="pending")  # a request, not activity
        body = self.counts(activity_since=seen.isoformat() + "Z")
        self.assertEqual(body["activity"], 4)
        self.assertEqual(body["total"], 1, "activity is not part of total")
        self.assertEqual(body["follow_requests"], 1)

    def test_activity_since_is_strictly_newer_and_takes_offsets(self):
        c = self.comment(self.ruth, self.story, self.ago(minutes=30))
        at = c.created_at
        self.assertEqual(self.counts(activity_since=at.isoformat() + "Z")["activity"], 0)
        just_before = at - timedelta(microseconds=1)
        self.assertEqual(self.counts(activity_since=just_before.isoformat() + "Z")["activity"], 1)
        shifted = (just_before - timedelta(hours=5)).isoformat() + "-05:00"
        self.assertEqual(self.counts(activity_since=shifted)["activity"], 1)

    def test_activity_matches_the_list_including_the_reply_rule(self):
        followers = add_event(self.db, self.tom, "For followers", privacy_level="followers")
        mine = self.comment(self.me, followers, self.ago(days=3))
        self.comment(self.tom, followers, self.ago(minutes=2), parent=mine)
        mine_here = self.comment(self.me, self.story, self.ago(days=3))
        self.comment(self.ruth, self.story, self.ago(minutes=1), parent=mine_here)
        since = self.ago(days=1).isoformat() + "Z"
        self.assertEqual(self.counts(activity_since=since)["activity"], 1)
        add_follow(self.db, self.me, self.tom)
        self.assertEqual(self.counts(activity_since=since)["activity"], 2)
        self.assertEqual(len(self.items()), 2)

    def test_activity_keeps_to_the_60_days(self):
        self.like(self.ruth, self.story, self.ago(days=61))
        self.like(self.ruth, self.story, self.ago(days=59))
        old = self.ago(days=365).isoformat() + "Z"
        self.assertEqual(self.counts(activity_since=old)["activity"], 1)

    def test_activity_is_capped_at_99(self):
        for k in range(60):
            self.like(self.ruth, self.story, self.ago(k))
            self.photo_like(self.tom, self.image(self.story), self.ago(k))
        since = self.ago(days=1).isoformat() + "Z"
        self.assertEqual(self.counts(activity_since=since)["activity"], 99)

    def test_a_bad_activity_since_is_422(self):
        for bad in ("soon", "2026-02-30T00:00:00Z", ""):
            self.assertEqual(self.client.get(COUNTS, params={"activity_since": bad}).status_code, 422, bad)


if __name__ == "__main__":
    unittest.main()
