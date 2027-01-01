"""
A paid plan gives access until its end date: a member who cancels keeps what they paid
for, and a plan with a set end date and no Stripe subscription stops on that date.

    cd backend && .venv/bin/python -m unittest tests.test_paid_until_access -v
"""
import unittest
from datetime import datetime, timedelta

from tests.helpers import make_session, add_user

from app.api.users import get_current_user_profile
from app.models.user import User
from app.utils.privacy import is_user_subscription_active, paid_plan_filter

NOW = datetime.utcnow()
LATER, EARLIER = NOW + timedelta(days=20), NOW - timedelta(days=20)

# name, tier, status, ends at, Stripe subscription, has access
CASES = [
    ("canceled_paid_up", "premium", "canceled", LATER, "sub_1", True),
    ("canceled_over", "premium", "canceled", EARLIER, "sub_2", False),
    ("canceled_no_date", "premium", "canceled", None, "sub_3", False),
    ("renewing", "premium", "active", LATER, "sub_4", True),
    ("renewal_late", "premium", "active", EARLIER, "sub_5", True),
    ("lifetime", "premium", "active", None, None, True),
    ("set_date", "premium", "active", LATER, None, True),
    ("set_date_over", "premium", "active", EARLIER, None, False),
    ("expired", "free", "expired", LATER, None, False),
]


class PaidUntilAccessTest(unittest.TestCase):
    def setUp(self):
        self.db = make_session()
        self.users = {}
        for name, tier, status, ends, sub, _ in CASES:
            self.users[name] = add_user(
                self.db, name, subscription_tier=tier, subscription_status=status,
                subscription_ends_at=ends, stripe_subscription_id=sub,
                trial_start_date=NOW - timedelta(days=90), trial_end_date=NOW - timedelta(days=60))
        self.db.commit()

    def tearDown(self):
        self.db.close()

    def test_member_and_author_rules_agree(self):
        in_sql = {u.username for u in self.db.query(User).filter(paid_plan_filter())}
        for name, *_, access in CASES:
            with self.subTest(name):
                user = self.users[name]
                self.assertEqual(user.can_access_content(), access)
                self.assertEqual(is_user_subscription_active(user), access)
                self.assertEqual(user.username in in_sql, access)

    def test_profile_says_whether_the_plan_renews(self):
        self.assertFalse(get_current_user_profile(self.users["set_date"], self.db)["subscription_renews"])
        self.assertTrue(get_current_user_profile(self.users["renewing"], self.db)["subscription_renews"])

    def test_profile_expires_a_set_date_that_has_passed(self):
        me = get_current_user_profile(self.users["set_date_over"], self.db)
        self.assertEqual((me["subscription_status"], me["subscription_tier"]), ("expired", "free"))
        self.assertFalse(me["can_access_content"])

    def test_profile_keeps_a_canceled_member_until_the_date(self):
        me = get_current_user_profile(self.users["canceled_paid_up"], self.db)
        self.assertEqual(me["subscription_status"], "canceled")
        self.assertTrue(me["can_access_content"])


if __name__ == "__main__":
    unittest.main()
