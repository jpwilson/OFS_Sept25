"""
POST /api/v1/email/share-event emails a story's own share link (/share/<token>).

Only the story's author can send it, on the same terms as making a share link. A
live link is reused and an expired one replaced (5 days). Each send counts against
the daily allowance invitation emails use; the note is plain text of at most 500
characters with no links; the sender's name cannot carry a link; HTML in the note
arrives escaped. An email-service error answers 503 and leaves the link in place.
The recipient's address and the note never reach the logs.

    cd backend && .venv/bin/python -m unittest tests.test_share_email -v
"""
import contextlib
import io
import unittest
from datetime import datetime, timedelta
from unittest import mock

from fastapi.testclient import TestClient

from tests.helpers import make_session, add_user, add_event

from app.core.database import get_db
from app.core.deps import get_current_user
from app.models.app_setting import AppSetting
from app.models.share_token import ShareToken
from app.api import invitations
from app.services import email_service

RECIPIENT = "Cousin.Mae@example.org"


class ShareStoryByEmailTest(unittest.TestCase):
    def setUp(self):
        from app.main import app
        db = self.db = make_session()
        self.author = add_user(db, "nana", display_name="Nana Ruth")
        self.other = add_user(db, "stranger")
        self.story = add_event(db, self.author, "Summer at the lake")
        db.commit()

        self.app = app
        self.member = self.author
        app.dependency_overrides[get_db] = lambda: db
        app.dependency_overrides[get_current_user] = lambda: self.member
        self.addCleanup(app.dependency_overrides.clear)
        self.client = TestClient(app, raise_server_exceptions=False)

        self.logged = ""
        self.sent = []
        self.send_result = {"id": "re_1"}
        p = mock.patch.object(email_service, "send_email",
                              side_effect=lambda **kw: self.sent.append(kw) or self.send_result)
        p.start()
        self.addCleanup(p.stop)

    def tearDown(self):
        self.db.close()

    def post(self, **body):
        body.setdefault("event_id", self.story.id)
        body.setdefault("recipient_email", RECIPIENT)
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            r = self.client.post("/api/v1/email/share-event", json=body)
        self.logged += out.getvalue()
        return r

    def emails_counted_today(self, user):
        row = self.db.query(AppSetting).filter(AppSetting.key == f"invitation_emails:{user.id}").first()
        return int(row.value.partition(":")[2]) if row else 0

    # The author can send, and the email carries the story's own link

    def test_author_sends_the_story_own_share_link(self):
        r = self.post(personal_message="Thought you'd love this!")
        self.assertEqual(r.status_code, 200, r.text)
        self.db.refresh(self.story)
        self.assertTrue(self.story.share_enabled)
        self.assertTrue(self.story.share_token)
        url = f"https://www.ourfamilysocials.com/share/{self.story.share_token}"
        self.assertEqual(r.json()["share_url"], url)
        self.assertTrue(r.json()["success"])

        self.assertEqual(len(self.sent), 1)
        mail = self.sent[0]
        self.assertEqual(mail["to"], RECIPIENT)
        self.assertIn(f'href="{url}"', mail["html"])
        self.assertNotIn("/shared/", mail["html"])
        self.assertIn("Nana Ruth", mail["subject"])
        self.assertIn("Summer at the lake", mail["subject"])
        self.assertIn("Thought you&#x27;d love this!", mail["html"])
        # No rows in the old share_tokens table, which nothing serves
        self.assertEqual(self.db.query(ShareToken).count(), 0)

    def test_new_link_lasts_five_days_and_the_email_says_so(self):
        self.post()
        self.db.refresh(self.story)
        left = self.story.share_expires_at - datetime.utcnow()
        self.assertGreater(left, timedelta(days=4, hours=23))
        self.assertLessEqual(left, timedelta(days=5))
        self.assertEqual(self.story.share_view_count, 0)
        self.assertIsNotNone(self.story.share_created_at)
        self.assertIn("about 5 more days", self.sent[0]["html"])
        self.assertNotIn("7 days", self.sent[0]["html"])

    def test_live_link_is_reused(self):
        expires = datetime.utcnow() + timedelta(days=2, hours=1)
        self.story.share_token = "live-token"
        self.story.share_enabled = True
        self.story.share_expires_at = expires
        self.story.share_view_count = 7
        self.db.commit()

        r = self.post()
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(r.json()["share_url"], "https://www.ourfamilysocials.com/share/live-token")
        self.db.refresh(self.story)
        self.assertEqual(self.story.share_token, "live-token")
        self.assertEqual(self.story.share_expires_at, expires)
        self.assertEqual(self.story.share_view_count, 7)
        self.assertIn("/share/live-token", self.sent[0]["html"])
        self.assertIn("about 2 more days", self.sent[0]["html"])

    def test_expired_link_is_replaced(self):
        self.story.share_token = "old-token"
        self.story.share_enabled = True
        self.story.share_expires_at = datetime.utcnow() - timedelta(hours=1)
        self.db.commit()

        r = self.post()
        self.assertEqual(r.status_code, 200, r.text)
        self.db.refresh(self.story)
        self.assertNotEqual(self.story.share_token, "old-token")
        self.assertGreater(self.story.share_expires_at, datetime.utcnow() + timedelta(days=4))
        self.assertEqual(r.json()["share_url"],
                         f"https://www.ourfamilysocials.com/share/{self.story.share_token}")
        self.assertNotIn("old-token", self.sent[0]["html"])

    def test_turned_off_link_is_replaced(self):
        self.story.share_token = "off-token"
        self.story.share_enabled = False
        self.story.share_expires_at = datetime.utcnow() + timedelta(days=3)
        self.db.commit()

        self.post()
        self.db.refresh(self.story)
        self.assertTrue(self.story.share_enabled)
        self.assertNotEqual(self.story.share_token, "off-token")

    # Who may send which story

    def test_not_the_author_gets_403_and_nothing_is_sent(self):
        self.member = self.other
        r = self.post()
        self.assertEqual(r.status_code, 403)
        self.assertEqual(self.sent, [])
        self.db.refresh(self.story)
        self.assertIsNone(self.story.share_token)
        self.assertEqual(self.emails_counted_today(self.other), 0)

    def test_missing_or_deleted_story_gets_404(self):
        gone = add_event(self.db, self.author, "Deleted story", is_deleted=True)
        self.db.commit()
        for event_id in (999999, gone.id):
            r = self.post(event_id=event_id)
            self.assertEqual(r.status_code, 404, event_id)
        self.assertEqual(self.sent, [])

    def test_unpublished_story_is_refused_like_a_share_link(self):
        draft = add_event(self.db, self.author, "Draft", is_published=False)
        self.db.commit()
        r = self.post(event_id=draft.id)
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.json()["detail"], "Cannot share unpublished events")
        self.assertEqual(self.sent, [])

    # What goes into the email

    def test_message_with_a_link_gets_422_in_plain_words(self):
        for message in ("See https://bad.example", "go to www.prizes.biz now", "win at cheap-pills.ru"):
            r = self.post(personal_message=message)
            self.assertEqual(r.status_code, 422, message)
            self.assertIsInstance(r.json()["detail"], str)
            self.assertIn("Links are not allowed", r.json()["detail"])
        self.assertEqual(self.sent, [])
        self.assertEqual(self.emails_counted_today(self.author), 0)

    def test_message_over_500_characters_gets_422(self):
        r = self.post(personal_message="a" * 501)
        self.assertEqual(r.status_code, 422)
        self.assertIn("500 characters", r.json()["detail"])
        self.assertEqual(self.sent, [])

        r = self.post(personal_message="a" * 500)
        self.assertEqual(r.status_code, 200, r.text)

    def test_message_is_optional(self):
        for body in ({}, {"personal_message": None}, {"personal_message": "   "}):
            r = self.post(**body)
            self.assertEqual(r.status_code, 200, r.text)

    def test_bad_recipient_address_gets_422(self):
        r = self.post(recipient_email="not-an-address")
        self.assertEqual(r.status_code, 422)
        self.assertEqual(self.sent, [])

    def test_html_in_the_message_arrives_escaped(self):
        r = self.post(personal_message='<b onclick="x()">Hi</b><script>alert(1)</script>')
        self.assertEqual(r.status_code, 200, r.text)
        html = self.sent[0]["html"]
        self.assertNotIn("<script>", html)
        self.assertNotIn("<b onclick", html)
        self.assertIn("&lt;script&gt;alert(1)&lt;/script&gt;", html)
        self.assertIn("&lt;b onclick=&quot;x()&quot;&gt;Hi&lt;/b&gt;", html)

    def test_html_in_the_title_and_name_arrives_escaped(self):
        self.author.display_name = "<i>Nana</i>"
        self.story.title = "<img src=x>Lake"
        self.db.commit()
        self.post()
        html = self.sent[0]["html"]
        self.assertNotIn("<i>Nana</i>", html)
        self.assertNotIn("<img src=x>", html)
        self.assertIn("&lt;i&gt;Nana&lt;/i&gt;", html)
        self.assertIn("&lt;img src=x&gt;Lake", html)

    def test_sender_name_with_a_link_falls_back_to_the_username(self):
        self.author.display_name = "Free money at www.scam.biz"
        self.db.commit()
        self.post()
        mail = self.sent[0]
        self.assertNotIn("scam", mail["html"])
        self.assertNotIn("scam", mail["subject"])
        self.assertIn("nana", mail["subject"])

    def test_recipient_and_message_are_not_logged(self):
        self.post(personal_message="Our secret family recipe")
        self.send_result = {"error": "Resend rejected cousin.mae@example.org"}
        self.post(personal_message="Our secret family recipe")
        self.assertNotIn("cousin.mae", self.logged.lower())
        self.assertNotIn("secret family recipe", self.logged)

    # The daily allowance

    def test_each_send_counts_against_the_daily_allowance(self):
        self.post()
        self.post()
        self.assertEqual(self.emails_counted_today(self.author), 2)

    def test_daily_cap_answers_429(self):
        today = datetime.utcnow().strftime("%Y-%m-%d")
        self.db.add(AppSetting(key=f"invitation_emails:{self.author.id}",
                               value=f"{today}:{invitations.MAX_INVITATION_EMAILS_PER_DAY}"))
        self.db.commit()
        r = self.post()
        self.assertEqual(r.status_code, 429)
        self.assertIn(str(invitations.MAX_INVITATION_EMAILS_PER_DAY), r.json()["detail"])
        self.assertEqual(self.sent, [])

    def test_story_emails_and_invitations_share_one_cap(self):
        cap = invitations.MAX_INVITATION_EMAILS_PER_DAY
        for _ in range(cap):
            self.assertEqual(self.post().status_code, 200)
        r = self.client.post("/api/v1/invitations", json={"email": "new.person@example.org"})
        self.assertEqual(r.status_code, 429)

    # When the email cannot be sent

    def test_email_service_error_answers_503_and_keeps_the_link(self):
        self.send_result = {"error": "Resend is down"}
        r = self.post()
        self.assertEqual(r.status_code, 503)
        detail = r.json()["detail"]
        self.assertIsInstance(detail, str)
        self.assertNotIn("Resend", detail)
        self.assertIn("link still works", detail)
        self.db.refresh(self.story)
        self.assertTrue(self.story.share_enabled)
        self.assertTrue(self.story.share_token)
        self.assertGreater(self.story.share_expires_at, datetime.utcnow())

    def test_missing_api_key_still_answers_200(self):
        self.send_result = {"id": "test", "error": "No API key configured"}
        r = self.post()
        self.assertEqual(r.status_code, 200, r.text)
        self.db.refresh(self.story)
        self.assertEqual(r.json()["share_url"],
                         f"https://www.ourfamilysocials.com/share/{self.story.share_token}")


if __name__ == "__main__":
    unittest.main()
