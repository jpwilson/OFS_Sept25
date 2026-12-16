"""
Preview cards for shared story links (GET /api/v1/preview/event/{identifier} and
GET /api/v1/preview/share/{token}).

A card shows a story only when a signed-out stranger could open the same link;
every other case gets one byte-identical 404. The routes run one SELECT and write
nothing, escape every value, and use a cover image only when it is our own media.

    cd backend && .venv/bin/python -m unittest tests.test_link_preview -v
"""
import unittest
from datetime import datetime, timedelta
from html.parser import HTMLParser
from unittest import mock

from fastapi.testclient import TestClient
from sqlalchemy import event as sa_event
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import sessionmaker

from tests.helpers import make_engine, add_user, add_event

from app.api import link_preview
from app.core.config import settings
from app.core.database import get_db
from app.core.deps import get_current_user, get_current_user_optional
from app.models.custom_group import CustomGroup
from app.models.event import Event

R2 = "media.example.test"
SUPA = "https://proj.supabase.test"
UUID = "0f8fad5b-d9cb-469f-a165-70867728950e"
DEFAULT_IMAGE = "https://www.ourfamilysocials.com/og-share.jpg"
SIZE_TAGS = ('<meta property="og:image:width" content="1200">'
             '<meta property="og:image:height" content="630">')

# create_share_link makes tokens with secrets.token_urlsafe(32): 43 characters.
TOKEN_OPEN = "A" * 42 + "1"
TOKEN_PRIVATE = "B" * 42 + "2"
TOKEN_LAPSED = "C" * 42 + "3"
TOKEN_EXPIRED = "D" * 42 + "4"
TOKEN_OFF = "E" * 42 + "5"
TOKEN_DRAFT = "F" * 42 + "6"
TOKEN_DELETED = "G" * 42 + "7"
TOKEN_UNKNOWN = "H" * 42 + "8"


class _Tags(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tags = []

    def handle_starttag(self, tag, attrs):
        self.tags.append(tag)


def tags_in(body):
    parser = _Tags()
    parser.feed(body)
    return set(parser.tags)


class LinkPreviewTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from app.main import app
        cls.app = app

    def setUp(self):
        self.engine = make_engine()
        Session = sessionmaker(bind=self.engine)
        db = Session()
        self.ids = self.build(db)
        db.commit()
        db.close()

        def session_per_request():
            s = Session()
            try:
                yield s
            finally:
                s.close()

        self.Session = Session
        self.app.dependency_overrides[get_db] = session_per_request
        # Were the routes to look at the caller, they would see the author.
        self.app.dependency_overrides[get_current_user_optional] = lambda: self.author
        self.app.dependency_overrides[get_current_user] = lambda: self.author
        self.addCleanup(self.app.dependency_overrides.clear)

        for name, value in (("R2_PUBLIC_DOMAIN", R2), ("SUPABASE_URL", SUPA)):
            p = mock.patch.object(settings, name, value)
            p.start()
            self.addCleanup(p.stop)

        self.statements = []
        self.commits = []
        sa_event.listen(self.engine, "before_cursor_execute", self._on_sql)
        sa_event.listen(self.engine, "commit", self._on_commit)
        self.client = TestClient(self.app)

    def _on_sql(self, conn, cursor, statement, parameters, context, executemany):
        self.statements.append(statement)

    def _on_commit(self, conn):
        self.commits.append(conn)

    def build(self, db):
        self.author = add_user(db, "ann", full_name="Ann Lee")
        lapsed = add_user(db, "lapsed", subscription_tier="free", subscription_status="expired")
        group = CustomGroup(name="Cousins", owner_id=self.author.id)
        db.add(group)
        db.flush()
        later = datetime.utcnow() + timedelta(days=3)
        earlier = datetime.utcnow() - timedelta(hours=1)

        def story(title, level="public", author=None, **kw):
            kw.setdefault("summary", f"About {title}")
            kw.setdefault("view_count", 7)
            kw.setdefault("share_view_count", 3)
            return add_event(db, author or self.author, title, level, **kw).id

        ids = {
            "public": story("Beach day", slug="beach-day"),
            "followers": story("Followers story", "followers", slug="followers-story"),
            "close_family": story("Close story", "close_family", slug="close-story"),
            "custom_group": story("Group story", "custom_group", slug="group-story",
                                  custom_group_id=group.id),
            "private": story("Private story", "private", slug="private-story"),
            "draft": story("Draft story", is_published=False, slug="draft-story"),
            "deleted": story("Deleted story", is_deleted=True, slug="deleted-story"),
            "lapsed": story("Lapsed story", author=lapsed, slug="lapsed-story"),
            "share_open": story("Shared public", share_token=TOKEN_OPEN, share_enabled=True,
                                share_expires_at=later),
            "share_private": story("Shared private", "private", share_token=TOKEN_PRIVATE,
                                   share_enabled=True, share_expires_at=later),
            "share_lapsed": story("Shared lapsed", "followers", author=lapsed,
                                  share_token=TOKEN_LAPSED, share_enabled=True, share_expires_at=later),
            "share_expired": story("Shared expired", "private", share_token=TOKEN_EXPIRED,
                                   share_enabled=True, share_expires_at=earlier),
            "share_off": story("Shared off", "private", share_token=TOKEN_OFF,
                               share_enabled=False, share_expires_at=later),
            "share_draft": story("Shared draft", share_token=TOKEN_DRAFT, share_enabled=True,
                                 share_expires_at=later, is_published=False),
            "share_deleted": story("Shared deleted", share_token=TOKEN_DELETED, share_enabled=True,
                                   share_expires_at=later, is_deleted=True),
        }
        return ids

    def get(self, path, **kw):
        self.statements.clear()
        self.commits.clear()
        return self.client.get(f"/api/v1/preview/{path}", **kw)

    def assert_card(self, r, title):
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(r.headers["content-type"], "text/html; charset=utf-8")
        self.assertEqual(r.headers["cache-control"], "public, max-age=0, s-maxage=120")
        self.assertEqual(r.headers["x-robots-tag"], "noindex")
        self.assertTrue(r.text.startswith("<!-- ofs-link-preview --><!doctype html>"))
        self.assertIn(f"<h1>{title}</h1>", r.text)
        self.assertNotIn("x-request-id", r.headers)

    def assert_refused(self, r):
        self.assertEqual(r.status_code, 404, r.text)
        self.assertEqual(r.content, b"Not found")
        self.assertEqual(r.headers["cache-control"], "public, max-age=0, s-maxage=60")

    def assert_read_only(self):
        self.assertEqual(len(self.statements), 1, self.statements)
        self.assertTrue(self.statements[0].lstrip().upper().startswith("SELECT"), self.statements[0])
        self.assertEqual(self.commits, [])

    def set_event(self, key, **values):
        db = self.Session()
        db.query(Event).filter(Event.id == self.ids[key]).update(values)
        db.commit()
        db.close()

    # ---- the privacy table ----

    def test_public_story_by_id_and_by_slug(self):
        for path in (f"event/{self.ids['public']}", "event/beach-day"):
            r = self.get(path)
            self.assert_card(r, "Beach day")
            self.assert_read_only()
        self.assertIn('content="https://www.ourfamilysocials.com/event/beach-day"', r.text)

    def test_other_audiences_are_refused(self):
        slugs = {"followers": "followers-story", "close_family": "close-story",
                 "custom_group": "group-story", "private": "private-story"}
        for key, slug in slugs.items():
            for path in (f"event/{self.ids[key]}", f"event/{slug}"):
                with self.subTest(key=key, path=path):
                    r = self.get(path)
                    self.assert_refused(r)
                    self.assert_read_only()

    def test_drafts_and_deleted_stories_are_refused(self):
        for key, slug in (("draft", "draft-story"), ("deleted", "deleted-story")):
            for path in (f"event/{self.ids[key]}", f"event/{slug}"):
                with self.subTest(path=path):
                    self.assert_refused(self.get(path))

    def test_public_story_of_a_lapsed_plan_is_refused(self):
        self.assert_refused(self.get(f"event/{self.ids['lapsed']}"))
        self.assert_refused(self.get("event/lapsed-story"))

    def test_public_story_of_an_ended_trial_is_refused(self):
        db = self.Session()
        trial = add_user(db, "trial", subscription_tier="free", subscription_status="trial",
                         trial_end_date=datetime.utcnow() - timedelta(days=1))
        add_event(db, trial, "Trial story", slug="trial-story")
        db.commit()
        db.close()
        self.assert_refused(self.get("event/trial-story"))

    def test_open_share_link_shows_any_audience_and_any_plan(self):
        for token, title in ((TOKEN_OPEN, "Shared public"), (TOKEN_PRIVATE, "Shared private"),
                             (TOKEN_LAPSED, "Shared lapsed")):
            with self.subTest(title=title):
                r = self.get(f"share/{token}")
                self.assert_card(r, title)
                self.assert_read_only()
                self.assertIn(f'content="https://www.ourfamilysocials.com/share/{token}"', r.text)

    def test_share_link_without_an_expiry_is_open(self):
        self.set_event("share_private", share_expires_at=None)
        self.assert_card(self.get(f"share/{TOKEN_PRIVATE}"), "Shared private")

    def test_closed_share_links_are_refused(self):
        for token in (TOKEN_EXPIRED, TOKEN_OFF, TOKEN_DRAFT, TOKEN_DELETED, TOKEN_UNKNOWN):
            with self.subTest(token=token[0]):
                r = self.get(f"share/{token}")
                self.assert_refused(r)
                self.assert_read_only()

    def test_a_share_token_does_not_open_the_event_address(self):
        self.assert_refused(self.get(f"event/{self.ids['share_private']}"))

    def test_unknown_and_malformed_addresses_are_refused(self):
        paths = [
            "event/999999", "event/no-such-story", "event/", "event/a.b", "event/a b",
            "event/%3Cscript%3E", "event/beach-day/extra", "event/" + "a" * 201,
            "event/99999999999999999999", "event/2147483648", "event/caf%C3%A9",
            "share/", "share/short", "share/" + "A" * 42, "share/" + "A" * 44,
            "share/" + "A" * 42 + ".", "share/" + TOKEN_OPEN + "/x", "share/" + TOKEN_OPEN.lower(),
            "profile/ann", "nothing", "event", "share",
        ]
        for path in paths:
            with self.subTest(path=path):
                r = self.get(path)
                self.assert_refused(r)
                self.assertLessEqual(len(self.statements), 1)
                self.assertEqual(self.commits, [])

    def test_malformed_addresses_run_no_query(self):
        for path in ("event/a.b", "event/" + "a" * 201, "event/2147483648", "share/short",
                     "share/" + "A" * 44, "nothing"):
            with self.subTest(path=path):
                self.get(path)
                self.assertEqual(self.statements, [])

    def test_every_refusal_is_byte_identical(self):
        paths = [
            "event/999999", "event/a.b", f"event/{self.ids['private']}", "event/followers-story",
            "event/draft-story", "event/deleted-story", "event/lapsed-story",
            f"share/{TOKEN_EXPIRED}", f"share/{TOKEN_OFF}", f"share/{TOKEN_DRAFT}",
            f"share/{TOKEN_DELETED}", f"share/{TOKEN_UNKNOWN}", "share/short", "nothing/at/all",
        ]
        answers = set()
        for path in paths:
            r = self.get(path, headers={"X-Request-ID": "probe-123", "Host": "evil.example"})
            answers.add((r.status_code, tuple(sorted(r.headers.items())), r.content))
        self.assertEqual(len(answers), 1, answers)
        self.assertNotIn("probe-123", repr(answers))

    def test_signed_in_author_still_gets_the_stranger_view(self):
        token = "Bearer whatever"
        r = self.get(f"event/{self.ids['private']}",
                     headers={"Authorization": token}, cookies={"session": "x"})
        self.assert_refused(r)

    def test_a_failure_is_503_and_logs_only_its_type(self):
        boom = OperationalError("SELECT secret-path", {}, Exception("db down"))
        for path, target in ((f"event/{self.ids['public']}", "_story_for_event"),
                             (f"share/{TOKEN_OPEN}", "_story_for_share")):
            with self.subTest(path=path), mock.patch.object(link_preview, target, side_effect=boom), \
                    self.assertLogs("ofs", level="INFO") as logs:
                r = self.get(path)
            self.assertEqual(r.status_code, 503)
            self.assertEqual(r.headers["cache-control"], "no-store")
            self.assertNotIn("ofs-link-preview", r.text)
            output = "\n".join(logs.output)
            self.assertIn("link preview failed: OperationalError", output)
            self.assertNotIn("secret-path", output)
            self.assertNotIn("db down", output)
            self.assertNotIn(TOKEN_OPEN, output)

    # ---- nothing is written ----

    def test_share_counts_and_switch_are_unchanged(self):
        for token in (TOKEN_OPEN, TOKEN_EXPIRED, TOKEN_OPEN, TOKEN_EXPIRED):
            self.get(f"share/{token}")
        self.get(f"event/{self.ids['public']}")
        db = self.Session()
        for key in ("share_open", "share_expired", "public"):
            e = db.query(Event).get(self.ids[key])
            self.assertEqual((e.view_count, e.share_view_count), (7, 3))
        self.assertTrue(db.query(Event).get(self.ids["share_expired"]).share_enabled)
        self.assertTrue(db.query(Event).get(self.ids["share_open"]).share_enabled)
        db.close()

    def test_does_not_build_the_full_story(self):
        with mock.patch("app.api.events.build_event_dict", side_effect=AssertionError) as built:
            self.assert_card(self.get(f"share/{TOKEN_OPEN}"), "Shared public")
        built.assert_not_called()

    # ---- the words and escaping ----

    def test_title_and_summary_are_escaped(self):
        self.set_event("public", title='"><script>alert(1)</script>&',
                       summary='<b>bold</b> & "quoted" <img src=x onerror=alert(2)>')
        r = self.get("event/beach-day")
        self.assertEqual(r.status_code, 200)
        body = r.text
        self.assertIn("&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;&amp;", body)
        self.assertIn("&lt;b&gt;bold&lt;/b&gt; &amp; &quot;quoted&quot; &lt;img src=x onerror=alert(2)&gt;", body)
        self.assertNotIn("<script", body)
        self.assertNotIn("<img", body)
        self.assertEqual(tags_in(body), {"html", "head", "meta", "title", "body", "h1", "p", "a"})

    def test_description_markup_becomes_plain_escaped_text(self):
        self.set_event("public", summary=None, description=(
            '<p>Hello <b>world</b>&nbsp;&amp; <i>friends</i></p><script>alert(3)</script>'
            '<style>p{color:red}</style><p>Second &lt;tag&gt; "line"</p><img src=x onerror=alert(4)>'))
        body = self.get("event/beach-day").text
        self.assertIn("By Ann Lee. Hello world &amp; friends Second &lt;tag&gt; &quot;line&quot;", body)
        self.assertNotIn("alert", body)
        self.assertNotIn("color:red", body)
        self.assertEqual(tags_in(body), {"html", "head", "meta", "title", "body", "h1", "p", "a"})

    def test_control_characters_are_removed(self):
        self.set_event("public", title="Beach\x00 day\x1b\x07", summary="Sun\x0bny\r\nday")
        body = self.get("event/beach-day").text
        self.assertIn("<h1>Beach day</h1>", body)
        self.assertIn("By Ann Lee. Sun ny day", body)
        self.assertFalse(any(ord(c) < 32 and c != "\n" for c in body))

    def test_host_header_is_not_echoed(self):
        r = self.get("event/beach-day", headers={"Host": "evil.example", "X-Forwarded-Host": "evil.example"})
        self.assertNotIn("evil", r.text)
        self.assertNotIn("evil", repr(r.headers))

    def test_card_shape(self):
        body = self.get("event/beach-day").text
        self.assertEqual(body, (
            '<!-- ofs-link-preview --><!doctype html><html lang="en"><head><meta charset="utf-8">\n'
            '<title>Beach day · Our Family Socials</title>\n'
            '<meta name="description" content="By Ann Lee. About Beach day"><meta name="robots" content="noindex">\n'
            '<meta property="og:type" content="article"><meta property="og:site_name" content="Our Family Socials">\n'
            '<meta property="og:url" content="https://www.ourfamilysocials.com/event/beach-day">'
            '<meta property="og:title" content="Beach day">\n'
            '<meta property="og:description" content="By Ann Lee. About Beach day">'
            f'<meta property="og:image" content="{DEFAULT_IMAGE}">\n'
            f'{SIZE_TAGS}\n'
            '<meta property="og:image:alt" content="Beach day">\n'
            '<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="Beach day">\n'
            '<meta name="twitter:description" content="By Ann Lee. About Beach day">'
            f'<meta name="twitter:image" content="{DEFAULT_IMAGE}">\n'
            '</head><body><h1>Beach day</h1><p>By Ann Lee. About Beach day</p>'
            '<a href="https://www.ourfamilysocials.com/event/beach-day">Open on Our Family Socials</a></body></html>\n'
        ))

    def test_description_fallbacks(self):
        cases = [
            ({"summary": "  Short   summary  "}, "By Ann Lee. Short summary"),
            ({"summary": "   ", "description": "<p>From the story</p>"}, "By Ann Lee. From the story"),
            ({"summary": None, "description": "<p> </p><script>x</script>"},
             "By Ann Lee. A family story on Our Family Socials."),
            ({"summary": None, "description": None}, "By Ann Lee. A family story on Our Family Socials."),
        ]
        for values, expected in cases:
            with self.subTest(values=values):
                self.set_event("public", **values)
                self.assertIn(f"<p>{expected}</p>", self.get("event/beach-day").text)

    def test_username_when_there_is_no_full_name(self):
        db = self.Session()
        db.query(type(self.author)).filter_by(username="ann").update({"full_name": " "})
        db.commit()
        db.close()
        self.assertIn("<p>By ann. About Beach day</p>", self.get("event/beach-day").text)

    def test_empty_title_gets_the_default(self):
        self.set_event("public", title="  \t ")
        self.assertIn("<h1>A story on Our Family Socials</h1>", self.get("event/beach-day").text)

    def test_only_the_first_20kb_of_the_description_is_read(self):
        text = link_preview.plain_text("<p>" + "a " * 10240 + "</p><p>LATE</p>")
        self.assertNotIn("LATE", text)
        # a tag cut at the limit is not read as text
        cut = "x" * (20 * 1024 - 5) + "<p class='y'>"
        self.assertEqual(link_preview.plain_text(cut), "x" * (20 * 1024 - 5))

    def test_title_is_cut_on_a_word_at_90(self):
        title = " ".join(["word%02d" % i for i in range(30)])
        self.set_event("public", title=title)
        body = self.get("event/beach-day").text
        h1 = body.split("<h1>")[1].split("</h1>")[0]
        self.assertLessEqual(len(h1), 90)
        self.assertTrue(h1.endswith("…"))
        kept = h1[:-1]
        self.assertTrue(title.startswith(kept))
        self.assertEqual(title[len(kept)], " ")

    def test_description_is_cut_on_a_word_at_200(self):
        summary = " ".join(["summary%03d" % i for i in range(40)])
        self.set_event("public", summary=summary)
        body = self.get("event/beach-day").text
        p = body.split("<p>")[1].split("</p>")[0]
        self.assertLessEqual(len(p), 200)
        self.assertTrue(p.endswith("…"))
        full = f"By Ann Lee. {summary}"
        kept = p[:-1]
        self.assertTrue(full.startswith(kept))
        self.assertEqual(full[len(kept)], " ")

    def test_cut_counts_characters_before_escaping(self):
        self.set_event("public", title="&" * 200)
        h1 = self.get("event/beach-day").text.split("<h1>")[1].split("</h1>")[0]
        self.assertEqual(h1, "&amp;" * 89 + "…")

    def test_shorten(self):
        self.assertEqual(link_preview.shorten("short", 10), "short")
        self.assertEqual(link_preview.shorten("x" * 20, 10), "x" * 9 + "…")
        self.assertEqual(link_preview.shorten("one two three four", 12), "one two…")

    # ---- the image ----

    def image_of(self, cover):
        self.set_event("public", cover_image_url=cover)
        body = self.get("event/beach-day").text
        og = body.split('<meta property="og:image" content="')[1].split('"')[0]
        tw = body.split('<meta name="twitter:image" content="')[1].split('"')[0]
        self.assertEqual(og, tw)
        return og, SIZE_TAGS in body

    def test_r2_cover_uses_the_medium_copy_without_size_tags(self):
        for cover in (f"https://{R2}/full/{UUID}.jpg", f"https://{R2}/thumbnails/{UUID}.jpg",
                      f"https://{R2}/cdn-cgi/image/width=800,quality=82/full/{UUID}.jpg"):
            with self.subTest(cover=cover):
                self.assertEqual(self.image_of(cover), (f"https://{R2}/medium/{UUID}.jpg", False))

    def test_supabase_cover_uses_the_medium_copy_without_size_tags(self):
        cover = f"{SUPA}/storage/v1/object/public/{settings.SUPABASE_BUCKET}/full/{UUID}.jpg"
        expected = f"{SUPA}/storage/v1/object/public/{settings.SUPABASE_BUCKET}/medium/{UUID}.jpg"
        self.assertEqual(self.image_of(cover), (expected, False))

    def test_supabase_cover_saved_with_a_trailing_question_mark(self):
        # every cover on the live site looks like this: Supabase's public-URL helper adds the "?"
        base = f"{SUPA}/storage/v1/object/public/{settings.SUPABASE_BUCKET}"
        expected = f"{base}/medium/{UUID}.jpg"
        for cover in (f"{base}/medium/{UUID}.jpg?", f"{base}/full/{UUID}.jpg?"):
            with self.subTest(cover=cover):
                self.assertEqual(self.image_of(cover), (expected, False))

    def test_cloudinary_cover_is_cropped_to_the_card(self):
        cover = "https://res.cloudinary.com/ofs/image/upload/v1712345/stories/abc_123.jpg"
        self.assertEqual(self.image_of(cover), (
            "https://res.cloudinary.com/ofs/image/upload/c_fill,g_auto,w_1200,h_630,f_jpg,q_auto/"
            "v1712345/stories/abc_123.jpg", True))

    def test_cloudinary_cover_with_its_own_transformation_has_no_size_tags(self):
        cover = "https://res.cloudinary.com/ofs/image/upload/c_fill,w_400/v1712345/abc.jpg"
        self.assertEqual(self.image_of(cover), (
            "https://res.cloudinary.com/ofs/image/upload/c_fill,g_auto,w_1200,h_630,f_jpg,q_auto/"
            "c_fill,w_400/v1712345/abc.jpg", False))

    def test_any_other_cover_gives_the_site_image_with_size_tags(self):
        covers = [
            None, "", "   ",
            "javascript:alert(1)",
            "data:image/png;base64,iVBORw0KGgo=",
            f"http://{R2}/full/{UUID}.jpg",
            f"https://{R2}/full/{UUID}.jpg?x=1",
            f"https://{R2}/full/{UUID}.jpg??",
            f"https://{R2}/full/{UUID}.jpg?x=1?",
            f"{SUPA}/storage/v1/object/public/{settings.SUPABASE_BUCKET}/full/{UUID}.jpg?download=1",
            f"https://{R2}/videos/{UUID}.mp4",
            f"https://{R2}.evil.example/full/{UUID}.jpg",
            f"https://evil.example/full/{UUID}.jpg",
            f"{SUPA}/storage/v1/object/public/{settings.SUPABASE_BUCKET}/full/abcdef.png",
            f"{SUPA}/storage/v1/object/public/{settings.SUPABASE_VIDEO_BUCKET}/abcdef.mp4",
            "http://res.cloudinary.com/ofs/image/upload/v1/abc.jpg",
            "https://res.cloudinary.com/ofs/video/upload/v1/abc.mp4",
            "https://res.cloudinary.com/ofs/image/upload/v1/abc.jpg?x=1",
            "https://res.cloudinary.com/ofs/image/upload/../../evil.jpg",
            "https://res.cloudinary.com.evil.example/ofs/image/upload/v1/abc.jpg",
            'https://res.cloudinary.com/ofs/image/upload/v1/a"><script>.jpg',
        ]
        for cover in covers:
            with self.subTest(cover=cover):
                self.assertEqual(self.image_of(cover), (DEFAULT_IMAGE, True))

    # ---- logs ----

    def test_share_tokens_are_redacted_in_the_request_log(self):
        # GET /share/{token} reads the caller: a signed-out one here
        self.app.dependency_overrides[get_current_user_optional] = lambda: None
        for path in (f"/api/v1/preview/share/{TOKEN_OPEN}", f"/api/v1/share/{TOKEN_OPEN}",
                     f"/api/v1/preview/share/{TOKEN_UNKNOWN}"):
            with self.subTest(path=path), self.assertLogs("ofs", level="INFO") as logs:
                self.client.get(path)
            output = "\n".join(logs.output)
            self.assertNotIn(TOKEN_OPEN, output)
            self.assertNotIn(TOKEN_UNKNOWN, output)
            self.assertIn("share/[redacted]", output)

    def test_loggable_path(self):
        from app.main import loggable_path
        self.assertEqual(loggable_path("/api/v1/share/abc/def"), "/api/v1/share/[redacted]")
        self.assertEqual(loggable_path("/api/v1/preview/share/abc"), "/api/v1/preview/share/[redacted]")
        self.assertEqual(loggable_path("/api/v1/preview/event/beach-day"), "/api/v1/preview/event/beach-day")
        self.assertEqual(loggable_path("/api/v1/events/5/share"), "/api/v1/events/5/share")
        self.assertEqual(loggable_path("/api/v1/share-links"), "/api/v1/share-links")


if __name__ == "__main__":
    unittest.main()
