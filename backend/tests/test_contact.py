"""
POST /api/v1/contact (no account needed) emails support with the sender as reply-to,
answers 422 for a bad body, 429 after 5 messages an hour from one client, 503 when
the email could not be sent, and sends nothing when the hidden trap field is filled.
The message never reaches the logs.

    cd backend && .venv/bin/python -m unittest tests.test_contact -v
"""
import contextlib
import io
import unittest
from unittest import mock

from fastapi.testclient import TestClient

from app.api import contact as contact_api

GOOD = {"name": "Ann Lee", "email": "Ann@Example.com", "subject": "My account",
        "message": "Please delete my account.\nThanks, Ann", "website": ""}


class ContactTest(unittest.TestCase):
    def setUp(self):
        from app.main import app
        self.client = TestClient(app)
        contact_api._ip_limiter.reset()
        contact_api._email_limiter.reset()
        self.sent = []
        p = mock.patch.object(contact_api, "send_email",
                              side_effect=lambda **kw: self.sent.append(kw) or {"id": "re_1"})
        self.send = p.start()
        self.addCleanup(p.stop)

    def post(self, body, ip="203.0.113.9"):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            r = self.client.post("/api/v1/contact", json=body, headers={"x-forwarded-for": ip})
        return r, out.getvalue()

    def test_sends_to_support_with_reply_to(self):
        r, logged = self.post(GOOD)
        self.assertEqual((r.status_code, r.json()), (200, {"ok": True}))
        self.assertEqual(len(self.sent), 1)
        mail = self.sent[0]
        self.assertEqual(mail["to"], "support@ourfamilysocials.com")
        self.assertEqual(mail["reply_to"], "ann@example.com")
        self.assertIn("My account", mail["subject"])
        self.assertIn("Ann Lee", mail["subject"])
        self.assertIn("Please delete my account.<br>Thanks, Ann", mail["html"])
        self.assertNotIn("delete my account", logged)

    def test_no_account_needed(self):
        r = self.client.post("/api/v1/contact", json=GOOD)
        self.assertEqual(r.status_code, 200)

    def test_email_service_passes_reply_to_to_resend(self):
        from app.core.config import settings
        from app.services import email_service
        with mock.patch.object(settings, "RESEND_API_KEY", "re_test"), \
                mock.patch.object(email_service.resend.Emails, "send", return_value={"id": "re_2"}) as send:
            email_service.send_email(to="support@ourfamilysocials.com", subject="s", html="h",
                                     reply_to="ann@example.com")
            email_service.send_email(to="x@example.com", subject="s", html="h")
        self.assertEqual(send.call_args_list[0].args[0]["reply_to"], "ann@example.com")
        self.assertNotIn("reply_to", send.call_args_list[1].args[0])

    def test_html_in_the_message_is_escaped_and_subject_is_one_line(self):
        self.post({**GOOD, "name": "Eve\r\nBcc: x@y.z", "message": "<script>alert(1)</script> hello"})
        mail = self.sent[0]
        self.assertNotIn("\n", mail["subject"])
        self.assertNotIn("<script>", mail["html"])
        self.assertIn("&lt;script&gt;", mail["html"])

    def test_subject_is_optional(self):
        body = dict(GOOD)
        del body["subject"], body["website"]
        r, _ = self.post(body)
        self.assertEqual(r.status_code, 200)
        self.assertIn("Contact form", self.sent[0]["subject"])

    def test_bad_bodies_are_422(self):
        for change in ({"name": ""}, {"name": "   "}, {"name": "x" * 101}, {"email": "not-an-email"},
                       {"subject": "s" * 151}, {"message": "too short"}, {"message": "         a        "},
                       {"message": "m" * 5001}):
            r, _ = self.post({**GOOD, **change})
            self.assertEqual(r.status_code, 422, change)
        for missing in ("name", "email", "message"):
            body = dict(GOOD)
            del body[missing]
            self.assertEqual(self.post(body)[0].status_code, 422, missing)
        self.assertEqual(self.sent, [])
        self.assertEqual(self.post({**GOOD, "name": "x" * 100, "subject": "s" * 150,
                                    "message": "m" * 5000})[0].status_code, 200)

    def test_trap_field_answers_200_and_sends_nothing(self):
        r, _ = self.post({**GOOD, "website": "http://spam.example"})
        self.assertEqual((r.status_code, r.json()), (200, {"ok": True}))
        self.assertEqual(self.sent, [])

    def test_429_after_five_an_hour_from_one_address(self):
        for i in range(5):
            self.assertEqual(self.post({**GOOD, "email": f"p{i}@example.com"})[0].status_code, 200)
        self.assertEqual(self.post({**GOOD, "email": "p9@example.com"})[0].status_code, 429)
        self.assertEqual(self.post({**GOOD, "email": "p9@example.com"}, ip="198.51.100.4")[0].status_code, 200)
        self.assertEqual(len(self.sent), 6)

    def test_429_after_five_from_one_sender_on_different_networks(self):
        for i in range(5):
            self.assertEqual(self.post(GOOD, ip=f"198.51.100.{i}")[0].status_code, 200)
        self.assertEqual(self.post(GOOD, ip="198.51.100.99")[0].status_code, 429)

    def test_503_when_the_email_could_not_be_sent(self):
        self.send.side_effect = lambda **kw: {"error": "boom"}
        r, _ = self.post(GOOD)
        self.assertEqual(r.status_code, 503)
        self.assertIn("support@ourfamilysocials.com", r.json()["detail"])


if __name__ == "__main__":
    unittest.main()
