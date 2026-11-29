"""
Asking again after a decline: MAX_FOLLOW_ASKS requests in all per pair (contract rules 1-6).

    cd backend && .venv/bin/python -m unittest tests.test_follow_asks -v
"""
import unittest
from datetime import datetime, timedelta
from unittest import mock

from tests.follow_fixture import FollowCase
from tests.helpers import add_follow, add_user

from app.api import users as users_api
from app.models.user_mute import UserMute


class FirstAskTest(FollowCase):
    def test_rule_2_a_first_ask_creates_the_request_and_counts_one(self):
        r = self.ask()
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(r.json(), {"message": "Follow request sent to susie", "status": "pending", "asks_left": 4})
        self.assertEqual(self.follow_row().status, "pending")
        self.assertEqual(self.asks(), 1)
        self.assertEqual(self.emails.call_count, 1)

    def test_rule_2_a_first_ask_counts_on_from_an_earlier_count(self):
        # the pair's count survives with no follow row (for example after a block was lifted
        # and the count kept); a first ask adds one to it
        from app.models.follow_ask import FollowAsk
        self.db.add(FollowAsk(follower_id=self.johnny.id, following_id=self.susie.id, asks=2,
                              last_asked_at=datetime.utcnow()))
        self.db.commit()
        self.assertEqual(self.ask().json()["asks_left"], 2)
        self.assertEqual(self.asks(), 3)

    def test_asking_while_pending_or_accepted_answers_as_today(self):
        self.ask()
        self.assertEqual(self.ask().json(), {"message": "Already following this user"})
        self.accept()
        self.assertEqual(self.ask().json(), {"message": "Already following this user"})
        self.assertEqual(self.follow_row().status, "accepted")


class AskAgainTest(FollowCase):
    def test_rule_1_asking_again_after_a_decline(self):
        self.ask()
        self.decline()
        self.assertEqual(self.follow_row().status, "rejected")
        r = self.ask()
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(r.json(), {"message": "Follow request sent to susie", "status": "pending", "asks_left": 3})
        self.assertEqual(self.follow_row().status, "pending")
        self.assertEqual(self.asks(), 2)

    def test_rule_1_asking_again_after_withdrawing(self):
        self.ask()
        self.withdraw()
        self.assertEqual(self.follow_row().status, "cancelled")
        self.assertEqual(self.ask().json()["asks_left"], 3)
        self.assertEqual(self.follow_row().status, "pending")
        self.assertEqual(self.asks(), 2)

    def test_rule_3_at_the_limit_409_and_nothing_changes(self):
        for _ in range(5):
            self.assertEqual(self.ask().status_code, 200)
            self.decline()
        self.assertEqual(self.asks(), 5)
        r = self.ask()
        self.assertEqual(r.status_code, 409, r.text)
        self.assertEqual(r.json(), {"detail": "You can't ask to follow Susie again."})
        self.assertEqual(self.follow_row().status, "rejected")
        self.assertEqual(self.asks(), 5)
        self.assertEqual(self.requests_to(self.susie), [])

    def test_rule_3_the_name_is_display_name_else_full_name_else_username(self):
        bare = add_user(self.db, "bare")
        full = add_user(self.db, "full", full_name="Full Name")
        self.db.commit()
        for person, name in ((bare, "bare"), (full, "Full Name"), (self.susie, "Susie")):
            self.assertEqual(users_api._name(person), name)
        for _ in range(5):
            self.ask("full")
            self.decline(full)
        self.assertEqual(self.ask("full").json(), {"detail": "You can't ask to follow Full Name again."})

    def test_rule_4_a_withdrawn_ask_counts(self):
        for _ in range(5):
            self.assertEqual(self.ask().status_code, 200)
            self.withdraw()
        self.assertEqual(self.asks(), 5)
        self.assertEqual(self.ask().status_code, 409)
        self.assertEqual(self.follow_row().status, "cancelled")

    def test_rule_5_accepting_clears_the_count(self):
        self.ask()
        self.decline()
        self.ask()
        self.assertEqual(self.asks(), 2)
        self.accept()
        self.assertIsNone(self.asks())
        self.assertEqual(self.follow_row().status, "accepted")
        self.assertIsNone(self.is_following()["asks_left"])
        # after unfollowing, five fresh asks
        self.withdraw()
        self.assertEqual(self.is_following()["asks_left"], 5)

    def test_an_old_declined_request_allows_four_more(self):
        # declined before the count existed: the row counts as one ask
        add_follow(self.db, self.johnny, self.susie, status="rejected")
        self.db.commit()
        self.assertEqual(self.is_following(), {"is_following": False, "status": "rejected",
                                               "asks_left": 4, "blocked": False})
        for left in (3, 2, 1, 0):
            self.assertEqual(self.ask().json()["asks_left"], left)
            self.decline()
        self.assertEqual(self.ask().status_code, 409)

    def test_deleting_an_old_declined_request_keeps_its_ask(self):
        add_follow(self.db, self.johnny, self.susie, status="rejected")
        self.db.commit()
        self.assertEqual(self.withdraw().json(), {"message": "Unfollowed susie"})
        self.assertIsNone(self.follow_row())
        self.assertEqual(self.asks(), 1)
        self.assertEqual(self.is_following()["asks_left"], 4)

    def test_the_limit_can_be_changed(self):
        with mock.patch.object(users_api, "MAX_FOLLOW_ASKS", 2):
            self.assertEqual(self.ask().json()["asks_left"], 1)
            self.decline()
            self.assertEqual(self.ask().json()["asks_left"], 0)
            self.decline()
            self.assertEqual(self.ask().status_code, 409)
            self.assertEqual(self.is_following()["asks_left"], 0)


class AsksLeftTest(FollowCase):
    def test_asks_left_on_is_following(self):
        self.assertEqual(self.is_following(), {"is_following": False, "status": None, "asks_left": 5, "blocked": False})
        self.ask()
        self.assertEqual(self.is_following(), {"is_following": False, "status": "pending", "asks_left": 4,
                                               "blocked": False})
        self.decline()
        self.assertEqual(self.is_following(), {"is_following": False, "status": "rejected", "asks_left": 4,
                                               "blocked": False})
        self.ask()
        self.withdraw()
        self.assertEqual(self.is_following(), {"is_following": False, "status": None, "asks_left": 3,
                                               "blocked": False})
        self.ask()
        self.accept()
        self.assertEqual(self.is_following(), {"is_following": True, "status": "accepted", "asks_left": None,
                                               "blocked": False})

    def test_asks_left_never_goes_below_zero(self):
        from app.models.follow_ask import FollowAsk
        add_follow(self.db, self.johnny, self.susie, status="rejected")
        self.db.add(FollowAsk(follower_id=self.johnny.id, following_id=self.susie.id, asks=9,
                              last_asked_at=datetime.utcnow()))
        self.db.commit()
        self.assertEqual(self.is_following()["asks_left"], 0)
        self.assertEqual(self.ask().status_code, 409)


class EmailTest(FollowCase):
    def test_rule_6_asking_again_emails_once_a_day(self):
        self.ask()
        self.decline()
        self.ask()
        self.assertEqual(self.emails.call_count, 1, "asked again the same day: no second email")
        self.decline()
        row = self.follow_row()
        row.created_at = datetime.utcnow() - timedelta(days=2)
        self.db.commit()
        self.ask()
        self.assertEqual(self.emails.call_count, 2, "a day later the new ask is emailed")
        self.assertGreater(self.follow_row().created_at, datetime.utcnow() - timedelta(minutes=1))

    def test_rule_6_no_email_when_muted(self):
        self.db.add(UserMute(muter_id=self.susie.id, muted_user_id=self.johnny.id))
        self.db.commit()
        self.assertEqual(self.ask().status_code, 200)
        self.assertEqual(self.emails.call_count, 0)
        self.decline()
        row = self.follow_row()
        row.created_at = datetime.utcnow() - timedelta(days=2)
        self.db.commit()
        self.ask()
        self.assertEqual(self.emails.call_count, 0)

    def test_rule_6_no_email_when_blocked(self):
        self.ask()
        self.block(self.susie, self.johnny)
        self.withdraw()
        self.ask()
        self.assertEqual(self.emails.call_count, 1, "only the first ask, before the block")


if __name__ == "__main__":
    unittest.main()
