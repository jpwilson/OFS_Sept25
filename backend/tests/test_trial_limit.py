"""
The trial allows 5 published stories. The limit applies only when a story is being
published: a draft always saves, and publishing it later is still checked.

    cd backend && .venv/bin/python -m unittest tests.test_trial_limit -v
"""
import unittest
from datetime import datetime, timedelta

from fastapi import BackgroundTasks, HTTPException

from tests.helpers import make_session, add_user, add_event

from app.models.event import Event
from app.api import events as events_api
from app.schemas.event import EventCreate


class TrialLimitTest(unittest.TestCase):
    def setUp(self):
        db = self.db = make_session()
        now = datetime.utcnow()
        self.member = add_user(db, "trial", subscription_tier="free", subscription_status="trial",
                               trial_start_date=now - timedelta(days=2), trial_end_date=now + timedelta(days=28))
        for i in range(5):
            add_event(db, self.member, f"Story {i}")
        db.commit()

    def tearDown(self):
        self.db.close()

    def _create(self, is_published):
        return events_api.create_event(
            EventCreate(title="Summer at the lake", start_date=datetime(2026, 7, 1), description="<p>Hi</p>"),
            BackgroundTasks(), is_published=is_published, current_user=self.member, db=self.db)

    def test_draft_saves_at_the_limit(self):
        draft = self._create(is_published=False)
        self.assertFalse(draft.is_published)
        self.assertEqual(self.db.query(Event).filter(Event.is_published == False).count(), 1)

    def test_publishing_at_the_limit_is_refused_with_plain_words(self):
        with self.assertRaises(HTTPException) as cm:
            self._create(is_published=True)
        self.assertEqual(cm.exception.status_code, 403)
        detail = cm.exception.detail
        self.assertIn("Free plan limit reached", detail)  # older pages match on this
        self.assertIn("stories", detail)
        self.assertIn("Pro", detail)
        self.assertNotIn("Premium", detail)
        self.assertNotIn("events", detail)

    def test_publishing_the_draft_later_is_still_checked(self):
        draft = self._create(is_published=False)
        with self.assertRaises(HTTPException) as cm:
            events_api.publish_event(draft.id, BackgroundTasks(), current_user=self.member, db=self.db)
        self.assertEqual(cm.exception.status_code, 403)
        self.assertNotIn("Premium", cm.exception.detail)

    def test_under_the_limit_publishes(self):
        self.db.query(Event).filter(Event.title == "Story 0").update({"is_published": False})
        self.db.commit()
        self.assertTrue(self._create(is_published=True).is_published)


if __name__ == "__main__":
    unittest.main()
