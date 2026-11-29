"""
POST /api/v1/custom-groups/ answers with the new group and its saved members.

A group made together with its members used to save and then answer 500: the reply
was built before the members were committed, with no id and no added_at, which the
reply's model requires. People the owner does not follow, people who do not exist
and repeats are left out, as before.

    cd backend && .venv/bin/python -m unittest tests.test_custom_groups -v
"""
import unittest

from fastapi.testclient import TestClient

from tests.helpers import make_session, add_user, add_follow

from app.core.database import get_db
from app.core.deps import get_current_user
from app.models.custom_group import CustomGroup, CustomGroupMember


class CreateGroupWithMembersTest(unittest.TestCase):
    def setUp(self):
        from app.main import app
        db = self.db = make_session()
        self.owner = add_user(db, "maya")
        self.tom = add_user(db, "tom")
        self.ruth = add_user(db, "ruth")
        self.stranger = add_user(db, "stranger")
        add_follow(db, self.owner, self.tom)
        add_follow(db, self.owner, self.ruth)
        db.commit()

        app.dependency_overrides[get_db] = lambda: db
        app.dependency_overrides[get_current_user] = lambda: self.owner
        self.addCleanup(app.dependency_overrides.clear)
        self.client = TestClient(app, raise_server_exceptions=False)

    def tearDown(self):
        self.db.close()

    def make(self, **body):
        return self.client.post("/api/v1/custom-groups/", json=body)

    def test_a_group_made_with_members_answers_with_them(self):
        r = self.make(name="Run club", member_ids=[self.tom.id, self.ruth.id])
        self.assertEqual(r.status_code, 200, r.text)
        body = r.json()
        self.assertEqual(body["name"], "Run club")
        self.assertEqual(body["member_count"], 2)
        self.assertEqual(sorted(m["user_id"] for m in body["members"]), sorted([self.tom.id, self.ruth.id]))
        for m in body["members"]:
            self.assertIsInstance(m["id"], int)
            self.assertTrue(m["added_at"])
            self.assertEqual(m["group_id"], body["id"])
        self.assertEqual(self.db.query(CustomGroupMember).filter_by(group_id=body["id"]).count(), 2)

    def test_strangers_missing_people_and_repeats_are_left_out(self):
        r = self.make(name="Close ones", member_ids=[self.tom.id, self.tom.id, self.stranger.id, 987654])
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual([m["user_id"] for m in r.json()["members"]], [self.tom.id])
        self.assertEqual(self.db.query(CustomGroupMember).count(), 1)

    def test_a_group_made_with_nobody_answers_too(self):
        r = self.make(name="Just me")
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(r.json()["members"], [])
        self.assertEqual(self.db.query(CustomGroup).count(), 1)

    def test_a_second_group_with_the_same_name_is_refused(self):
        self.assertEqual(self.make(name="Run club").status_code, 200)
        self.assertEqual(self.make(name="Run club").status_code, 400)


if __name__ == "__main__":
    unittest.main()
