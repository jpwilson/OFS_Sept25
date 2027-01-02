"""
Photos and a voice note become a story: what the photos knew is saved with it, the
model's answer becomes safe HTML with nothing lost or invented, voice notes have their
own allowance, and strangers reading a public story get rounded places.

    cd backend && .venv/bin/python -m unittest tests.test_talk_your_story -v
"""
import json
import unittest
from datetime import datetime
from types import SimpleNamespace
from unittest import mock

import anthropic
import httpx
from fastapi import BackgroundTasks, HTTPException

from helpers import add_follow, add_user, make_session
from app.api import ai_creator
from app.api import events as events_api
from app.api.locations import get_event_locations
from app.api.users import get_user_events
from app.core.config import settings
from app.models.ai_usage_log import AIUsageLog
from app.schemas.event import EventCreate, PhotoMeta

A = "https://pub-x.r2.dev/full/a.jpg"
B = "https://pub-x.r2.dev/full/b.jpg"
MARK = ('<p><span data-location-marker="" data-location-name="Home" data-latitude="43.751234" '
        'data-longitude="-110.722345" data-timestamp="" data-place-id="" class="location-marker">Home</span></p>')


class SavedWithTheStoryTest(unittest.TestCase):
    def setUp(self):
        self.db = make_session()
        self.addCleanup(self.db.close)
        for i in range(3):
            add_user(self.db, f"seed{i}")  # the feed leaves out users 1 to 3, the demo family
        self.author = add_user(self.db, "author", subscription_tier="premium", subscription_status="active")
        self.follower = add_user(self.db, "follower", subscription_tier="premium", subscription_status="active")
        self.stranger = add_user(self.db, "stranger", subscription_tier="premium", subscription_status="active")
        add_follow(self.db, self.follower, self.author)
        self.db.commit()

    def make(self, level="followers", published=True, media=()):
        tasks = BackgroundTasks()
        ev = events_api.create_event(
            event_data=EventCreate(
                title="Lake", start_date=datetime(2026, 6, 16), privacy_level=level,
                latitude=43.751234, longitude=-110.722345,
                description=f'{MARK}<p><img src="{A}"></p><p><img src="{B}"></p>', media=list(media)),
            background_tasks=tasks, is_published=published, current_user=self.author, db=self.db)
        return ev, tasks

    def test_photo_details_are_saved_and_bad_ones_dropped(self):
        ev, _ = self.make(media=[
            {"image_url": A.replace("/full/", "/medium/"), "latitude": 43.75, "longitude": -110.72,
             "timestamp": "2026-06-16T09:30:00", "width": 4000, "height": 3000, "caption": " On the boat "},
            {"image_url": B, "latitude": 999, "longitude": 5, "timestamp": "0000:00:00", "width": -1},
            {"image_url": "https://elsewhere.test/c.jpg", "latitude": 1, "longitude": 1},
        ])
        rows = events_api.get_event(str(ev.id), db=self.db, current_user=self.author).event_images
        self.assertEqual([r.image_url for r in rows], [A, B])
        self.assertEqual((rows[0].latitude, rows[0].longitude, rows[0].caption, rows[0].width), (43.75, -110.72, "On the boat", 4000))
        self.assertEqual(rows[0].timestamp, datetime(2026, 6, 16, 9, 30))
        self.assertEqual((rows[1].latitude, rows[1].longitude, rows[1].timestamp, rows[1].width), (None, None, None, None))

    def test_odd_coordinates_become_none(self):
        for lat, lng in [(0, 0), (float("nan"), 3), (95, 3), (None, 3), ("x", 3)]:
            m = PhotoMeta(image_url=A, latitude=lat, longitude=lng)
            self.assertEqual((m.latitude, m.longitude), (None, None))

    def places(self, ev, viewer):
        got = events_api.get_event(str(ev.id), db=self.db, current_user=viewer)
        feed = events_api.get_events(skip=0, limit=10, category=None, order_by="event_date", db=self.db, current_user=viewer)
        mine = get_user_events("author", db=self.db, skip=0, limit=10, current_user=viewer)
        locs = get_event_locations(ev.id, None, self.db, viewer)
        return {got.latitude, got.event_images[0].latitude, got.locations[0].latitude, feed[0].latitude, mine[0].latitude, locs[0].latitude}, got.description

    def test_public_story_is_exact_for_followers_and_rounded_for_strangers(self):
        ev, _ = self.make("public", media=[{"image_url": A, "latitude": 43.751234, "longitude": -110.722345}])
        for viewer in (self.author, self.follower):
            lats, html = self.places(ev, viewer)
            self.assertEqual(lats, {43.751234})
            self.assertIn("43.751234", html)
        for viewer in (self.stranger, None):
            lats, html = self.places(ev, viewer)
            self.assertEqual(lats, {43.75})
            self.assertNotIn("43.751234", html)
            self.assertIn('data-latitude="43.75"', html)

    def test_story_for_followers_stays_exact(self):
        ev, _ = self.make("followers", media=[{"image_url": A, "latitude": 43.751234, "longitude": -110.722345}])
        self.assertEqual(self.places(ev, self.follower)[0], {43.751234})

    def test_first_publish_emails_followers_and_republishing_does_not(self):
        ev, tasks = self.make(published=False)
        self.assertEqual(tasks.tasks, [])
        first = BackgroundTasks()
        events_api.publish_event(ev.id, first, notify=True, current_user=self.author, db=self.db)
        self.assertEqual([t.kwargs["event_title"] for t in first.tasks], ["Lake"])
        events_api.unpublish_event(ev.id, current_user=self.author, db=self.db)
        again = BackgroundTasks()
        events_api.publish_event(ev.id, again, notify=False, current_user=self.author, db=self.db)
        self.assertEqual(again.tasks, [])


def pics(n, **kw):
    return [ai_creator.PhotoData(image_url=f"https://m.test/{i}.jpg?a=1&b=2", **kw) for i in range(1, n + 1)]


class StoryAnswerTest(unittest.TestCase):
    def test_html_is_escaped_and_no_photo_is_lost_or_doubled(self):
        html, captions = ai_creator.build_story_html([
            {"type": "chapter", "text": "Day <1>"},
            {"type": "photo", "photo": 2, "text": "Two"},
            {"type": "photo", "photo": 2, "text": "Again"},
            {"type": "photo", "photo": 9, "text": "No such"},
            {"type": "text", "text": "<script>x</script>\n\nNext"},
            {"type": "photo", "photo": 4, "text": ""},
            "junk",
        ], pics(5), "", places=False)
        self.assertNotIn("<script>", html)
        self.assertIn("<h1>Day &lt;1&gt;</h1>", html)
        self.assertIn("<p>Next</p>", html)
        for i in range(1, 6):
            self.assertEqual(html.count(f"/{i}.jpg?a=1&amp;b=2"), 1)
        order = [html.index(f"/{i}.jpg") for i in (2, 3, 4, 5)]
        self.assertEqual(order, sorted(order))
        self.assertEqual([c["caption"] for c in captions], ["Two"])

    def test_places_need_the_authors_words(self):
        blocks = [{"type": "place", "text": "Jenny Lake", "search": "Jenny Lake, Wyoming"}, {"type": "place", "text": "Paris", "search": "Paris"}]
        said = "we took the boat across jenny lake"
        html, _ = ai_creator.build_story_html(blocks, [], said, places=True)
        self.assertEqual(html, '<p data-ofs-place="Jenny Lake, Wyoming">Jenny Lake</p>')
        self.assertEqual(ai_creator.build_story_html(blocks, [], said, places=False)[0], "")

    def test_was_said_matches_whole_words(self):
        self.assertTrue(ai_creator.was_said("Jenny  Lake!", "across jenny lake."))
        self.assertFalse(ai_creator.was_said("Ann", "Joanna came"))
        self.assertFalse(ai_creator.was_said("", "anything"))


class AskTheModelTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.db = make_session()
        self.addCleanup(self.db.close)
        self.user = add_user(self.db, "writer", subscription_tier="premium", subscription_status="active")
        self.db.commit()
        for k in ("ANTHROPIC_API_KEY", "OPENAI_API_KEY"):
            p = mock.patch.object(settings, k, "test-key")
            p.start()
            self.addCleanup(p.stop)

    def reply(self, text, stop="end_turn"):
        return SimpleNamespace(stop_reason=stop, content=[SimpleNamespace(type="thinking", thinking=""), SimpleNamespace(type="text", text=text)])

    async def story(self, create, **kw):
        with mock.patch.object(anthropic, "Anthropic", return_value=SimpleNamespace(messages=SimpleNamespace(create=create))):
            return await ai_creator.generate_story(ai_creator.GenerateStoryRequest(photos=pics(2), **kw), current_user=self.user, db=self.db)

    async def test_details_come_only_from_what_was_said(self):
        words = "On Tuesday we went to Jenny Lake with Leo"
        create = mock.Mock(return_value=self.reply(json.dumps({
            "title": "Lake day", "category": "Vacation", "blocks": [{"type": "text", "text": "We went."}],
            "place": {"name": "Jenny Lake", "quote": "went to Jenny Lake"},
            "date": {"iso": "2026-06-16", "quote": "16 June"}, "people": ["Leo", "Maya"]})))
        got = await self.story(create, author_words=words)
        self.assertEqual((got.location_name, got.date, got.people), ("Jenny Lake", None, ["Leo"]))
        sent = create.call_args.kwargs
        self.assertEqual(sent["model"], "claude-sonnet-5-6")
        self.assertIn(words, sent["messages"][0]["content"][-1]["text"])
        self.assertNotIn("https://", sent["messages"][0]["content"][-1]["text"])

    async def test_an_answer_cut_short_is_an_error(self):
        with self.assertRaises(HTTPException) as ctx:
            await self.story(mock.Mock(return_value=self.reply('{"title": "L', stop="max_tokens")))
        self.assertEqual(ctx.exception.status_code, 500)

    async def test_a_refused_schema_is_asked_again_without_it(self):
        bad = anthropic.BadRequestError("no", response=httpx.Response(400, request=httpx.Request("POST", "https://x.test")), body=None)
        good = self.reply('```json\n{"title": "T", "blocks": [{"type": "text", "text": "Hi"}]}\n```')
        create = mock.Mock(side_effect=[bad, good])
        self.assertEqual((await self.story(create)).suggested_title, "T")
        self.assertNotIn("output_config", create.call_args.kwargs)

    def test_talking_does_not_use_up_writing(self):
        for _ in range(ai_creator.DAILY_LIMIT + 1):
            ai_creator.reserve_ai_use(self.user, "transcribe", self.db)
        for _ in range(ai_creator.DAILY_LIMIT):
            ai_creator.reserve_ai_use(self.user, "generate_story", self.db)
        with self.assertRaises(HTTPException):
            ai_creator.reserve_ai_use(self.user, "generate_questions", self.db)
        ai_creator.reserve_ai_use(self.user, "transcribe", self.db)
        self.assertEqual(self.db.query(AIUsageLog).count(), 2 * ai_creator.DAILY_LIMIT + 2)

    async def test_listening_falls_back_when_the_new_model_is_refused(self):
        import openai
        from io import BytesIO
        from starlette.datastructures import UploadFile
        gone = openai.NotFoundError("no model", response=httpx.Response(404, request=httpx.Request("POST", "https://x.test")), body=None)
        create = mock.Mock(side_effect=[gone, SimpleNamespace(text="hello")])
        client = SimpleNamespace(audio=SimpleNamespace(transcriptions=SimpleNamespace(create=create)))
        with mock.patch.object(openai, "OpenAI", return_value=client):
            got = await ai_creator.transcribe_audio(file=UploadFile(file=BytesIO(b"a"), filename="n.webm"), current_user=self.user, db=self.db)
        self.assertEqual(got, {"text": "hello"})
        self.assertEqual([c.kwargs["model"] for c in create.call_args_list], ["gpt-transcribe", "whisper-1"])


if __name__ == "__main__":
    unittest.main()
