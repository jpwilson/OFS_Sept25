"""
Being tagged never widens a story's audience: the tag lists (/me/tagged-events and
/me/tag-requests, with its count) show only stories the tagged person may open.

    cd backend && .venv/bin/python -m unittest tests.test_tag_lists_privacy -v
"""
import unittest

from tests.helpers import make_session, add_user, add_follow, add_event

from app.models.event_tag import EventTag
from app.api import event_tags as tags_api
from app.api import users as users_api


class TagListsPrivacyTest(unittest.TestCase):
    def setUp(self):
        db = self.db = make_session()
        self.mum = add_user(db, "mum")
        self.brother = add_user(db, "brother")
        add_follow(db, self.brother, self.mum)  # an ordinary follower, not close family
        self.story = add_event(db, self.mum, "Lake weekend", privacy_level="public",
                               summary="We swam", cover_image_url="https://media.example.test/full/a.jpg")
        db.commit()

    def tearDown(self):
        self.db.close()

    def tag(self, status, event=None):
        tag = EventTag(event_id=(event or self.story).id, tagged_user_id=self.brother.id,
                       tagged_by_id=self.mum.id, status=status)
        self.db.add(tag)
        self.db.commit()
        return tag

    def tagged_titles(self):
        return [e["title"] for e in tags_api.get_tagged_events(current_user=self.brother, db=self.db)]

    def request_titles(self):
        return [r.event_title for r in tags_api.get_my_tag_requests(current_user=self.brother, db=self.db)]

    def request_count(self):
        count = tags_api.get_tag_request_count(current_user=self.brother, db=self.db)["count"]
        badges = users_api.get_notification_counts(current_user=self.brother, db=self.db)
        self.assertEqual(badges["tag_requests"], count)
        return count

    def change(self, **fields):
        for key, value in fields.items():
            setattr(self.story, key, value)
        self.db.commit()

    def test_tagged_events_follow_the_current_audience(self):
        self.tag("accepted")
        self.assertEqual(self.tagged_titles(), ["Lake weekend"])
        self.change(privacy_level="followers")
        self.assertEqual(self.tagged_titles(), ["Lake weekend"])
        for level in ("private", "close_family"):
            self.change(privacy_level=level)
            self.assertEqual(self.tagged_titles(), [], level)

    def test_tag_requests_follow_the_current_audience(self):
        self.tag("pending")
        self.assertEqual((self.request_titles(), self.request_count()), (["Lake weekend"], 1))
        for fields in ({"privacy_level": "private"}, {"privacy_level": "close_family"},
                       {"is_published": False}, {"is_deleted": True}):
            self.change(privacy_level="public", is_published=True, is_deleted=False)
            self.change(**fields)
            self.assertEqual((self.request_titles(), self.request_count()), ([], 0), fields)
        self.change(privacy_level="public", is_published=True, is_deleted=False)
        self.assertEqual((self.request_titles(), self.request_count()), (["Lake weekend"], 1))


if __name__ == "__main__":
    unittest.main()
