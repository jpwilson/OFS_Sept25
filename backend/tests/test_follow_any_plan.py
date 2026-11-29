"""
POST /api/v1/users/{username}/follow: any member may ask to follow, whatever their plan.

Readers are free: someone whose trial has ended still reads the stories of the people
they follow, and must be able to follow a new relative too (the owner's decision of
29 November 2026). The route used to answer 403 "Your subscription has expired."

    cd backend && .venv/bin/python -m unittest tests.test_follow_any_plan -v
"""
import unittest
from datetime import datetime, timedelta
from unittest import mock

from fastapi.testclient import TestClient

from tests.helpers import make_session, add_user

from app.core.database import get_db
from app.core.deps import get_current_user
from app.models.follow import Follow


class FollowOnAnyPlanTest(unittest.TestCase):
    def setUp(self):
        from app.main import app
        db = self.db = make_session()
        long_ago = datetime.utcnow() - timedelta(days=90)
        # a reader whose 30-day trial ended two months ago and who never paid
        self.nana = add_user(db, "nana", subscription_tier="free", subscription_status="expired",
                             trial_start_date=long_ago, trial_end_date=long_ago + timedelta(days=30))
        self.kate = add_user(db, "kate")
        db.commit()

        self.member = self.nana
        app.dependency_overrides[get_db] = lambda: db
        app.dependency_overrides[get_current_user] = lambda: self.member
        self.addCleanup(app.dependency_overrides.clear)
        self.client = TestClient(app, raise_server_exceptions=False)
        # no email leaves the tests
        p = mock.patch("app.api.users.send_follow_request_email")
        p.start()
        self.addCleanup(p.stop)

    def tearDown(self):
        self.db.close()

    def test_the_reader_really_has_no_plan(self):
        self.assertFalse(self.nana.can_access_content())

    def test_a_member_whose_trial_ended_can_ask_to_follow(self):
        r = self.client.post("/api/v1/users/kate/follow")
        self.assertEqual(r.status_code, 200, r.text)
        follow = self.db.query(Follow).filter_by(follower_id=self.nana.id, following_id=self.kate.id).one()
        self.assertEqual(follow.status, "pending")

    def test_a_paying_member_can_still_ask(self):
        self.member = self.kate
        r = self.client.post("/api/v1/users/nana/follow")
        self.assertEqual(r.status_code, 200, r.text)


if __name__ == "__main__":
    unittest.main()
