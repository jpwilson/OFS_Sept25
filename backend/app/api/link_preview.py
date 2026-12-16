"""
Preview cards for shared story links.

A chat app (Messages, WhatsApp, Slack, ...) fetches a link before showing it. The
site's story-card function asks these routes for the card of /event/<id or slug> or
/share/<token>, and the routes answer as a signed-out stranger would see that link:

- GET /preview/event/{identifier}: the story when can_view_event(event, None) allows it
- GET /preview/share/{token}: the story when its share link is on and not expired,
  and the story is published and not deleted (the rules of GET /share/{token})

Every other case gets the same 404 refusal, so a card never confirms that a story
exists. The routes read the request path only (no cookie, no Authorization header),
run one SELECT, and never write: no view count, no expiry switch, no commit.
"""
import html
import logging
import re
import secrets
import unicodedata
from datetime import datetime
from html.parser import HTMLParser
from typing import Optional

from fastapi import APIRouter, Depends
from fastapi.responses import Response
from sqlalchemy.orm import Session, joinedload, raiseload

from ..core.config import settings
from ..core.database import get_db
from ..models.event import Event
from ..utils.privacy import can_view_event
from ..utils.r2_client import r2_public_url
from .upload import parse_media_url

router = APIRouter(tags=["link-preview"])
logger = logging.getLogger("ofs")

SITE = "https://www.ourfamilysocials.com"
SITE_NAME = "Our Family Socials"
DEFAULT_IMAGE = f"{SITE}/og-share.jpg"
MARKER = "<!-- ofs-link-preview -->"

# A story id (digits) or slug: the alphabet slugs are made of, bounded.
IDENTIFIER = re.compile(r"[A-Za-z0-9_-]{1,200}")
# create_share_link makes tokens with secrets.token_urlsafe(32): 43 characters of
# the URL-safe base64 alphabet. Nothing else can be a live token.
SHARE_TOKEN = re.compile(r"[A-Za-z0-9_-]{43}")
# Story ids are Postgres integers; a longer run of digits can match no story.
MAX_EVENT_ID = 2**31 - 1

TITLE_LIMIT = 90
DESCRIPTION_LIMIT = 200
DESCRIPTION_READ_LIMIT = 20 * 1024
DEFAULT_TITLE = "A story on Our Family Socials"
DEFAULT_TEXT = "A family story on Our Family Socials."

CARD_HEADERS = {
    "Cache-Control": "public, max-age=0, s-maxage=120",
    "X-Robots-Tag": "noindex",
}
REFUSAL_BODY = b"Not found"
REFUSAL_HEADERS = {"Cache-Control": "public, max-age=0, s-maxage=60"}

# A legacy Cloudinary image: https://res.cloudinary.com/<cloud>/image/upload/<rest>,
# where <rest> is optional transformation segments, an optional version and the
# public id, in a narrow alphabet with no query string or fragment.
CLOUDINARY_IMAGE = re.compile(
    r"https://res\.cloudinary\.com/([A-Za-z0-9_-]{1,100})/image/upload/([A-Za-z0-9_.,:/-]{1,500})"
)
CLOUDINARY_CARD = "c_fill,g_auto,w_1200,h_630,f_jpg,q_auto/"
# A Cloudinary transformation segment, e.g. "w_800" or "c_fill,w_400,h_300".
CLOUDINARY_TRANSFORM = re.compile(r"[a-z]{1,3}_[A-Za-z0-9_.:-]+(?:,[a-z]{1,3}_[A-Za-z0-9_.:-]+)*")


def refusal() -> Response:
    """The one answer for every story that may not be shown, whatever the reason."""
    return Response(content=REFUSAL_BODY, status_code=404, media_type="text/plain",
                    headers=dict(REFUSAL_HEADERS))


def unavailable() -> Response:
    return Response(content=b"Service unavailable", status_code=503, media_type="text/plain",
                    headers={"Cache-Control": "no-store"})


# ---- the words ----

_WHITESPACE = re.compile(r"\s+")


def clean_text(value: Optional[str]) -> str:
    """Whitespace collapsed to single spaces, control characters removed."""
    if not value or not isinstance(value, str):
        return ""
    value = _WHITESPACE.sub(" ", value)
    value = "".join(ch for ch in value if unicodedata.category(ch) not in ("Cc", "Cs"))
    return value.strip()


def shorten(text: str, limit: int) -> str:
    """text when it fits, else cut on a word boundary and ended with "…" (at most
    limit characters in all). A single long word is cut where the limit falls."""
    if len(text) <= limit:
        return text
    cut = text[:limit - 1]
    space = cut.rfind(" ")
    if space >= limit // 2:
        cut = cut[:space]
    return cut.rstrip(" ,;:-") + "…"


class _PlainText(HTMLParser):
    """The text of a story's HTML: entities unescaped, script and style skipped,
    a space for each tag."""

    SKIPPED = {"script", "style"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []
        self.skipping = 0

    def handle_starttag(self, tag, attrs):
        if tag in self.SKIPPED:
            self.skipping += 1
        self.parts.append(" ")

    def handle_endtag(self, tag):
        if tag in self.SKIPPED and self.skipping:
            self.skipping -= 1
        self.parts.append(" ")

    def handle_startendtag(self, tag, attrs):
        self.parts.append(" ")

    def handle_data(self, data):
        if not self.skipping:
            self.parts.append(data)


def plain_text(markup: Optional[str]) -> str:
    """The plain text of the first 20 KB of a story's HTML description."""
    if not markup or not isinstance(markup, str):
        return ""
    markup = markup[:DESCRIPTION_READ_LIMIT]
    # A tag cut off by the limit is dropped rather than read as text.
    last_open = markup.rfind("<")
    if last_open > markup.rfind(">"):
        markup = markup[:last_open]
    parser = _PlainText()
    try:
        parser.feed(markup)
        parser.close()
    except Exception:
        return ""
    return clean_text("".join(parser.parts))


def card_title(event: Event) -> str:
    return shorten(clean_text(event.title), TITLE_LIMIT) or DEFAULT_TITLE


def card_description(event: Event) -> str:
    author = event.author
    name = clean_text(author.full_name) or clean_text(author.username)
    text = clean_text(event.summary) or plain_text(event.description) or DEFAULT_TEXT
    return shorten(f"By {name}. {text}", DESCRIPTION_LIMIT)


# ---- the image ----

def card_image(cover_url: Optional[str]):
    """(image URL, True when it is known to be 1200x630) for a story's cover.

    The cover URL comes from the client, so only our own media is used: the medium
    copy of a cover in our storage, or a legacy Cloudinary image cropped to the card
    size. Anything else gives the site's share image."""
    # Supabase's public-URL helper ends an address with a bare "?", and covers saved
    # through it carry that. That one character is dropped; a real query string is
    # still refused below.
    if isinstance(cover_url, str) and cover_url.endswith("?") and "?" not in cover_url[:-1]:
        cover_url = cover_url[:-1]

    ref = parse_media_url(cover_url)
    if ref is not None:
        if ref.kind != "image" or not ref.name.endswith(".jpg"):
            return DEFAULT_IMAGE, True
        if ref.store == "r2":
            return r2_public_url(f"medium/{ref.name}"), False
        base = settings.SUPABASE_URL.rstrip("/") + "/storage/v1/object/public/"
        return f"{base}{ref.bucket}/medium/{ref.name}", False

    if isinstance(cover_url, str):
        m = CLOUDINARY_IMAGE.fullmatch(cover_url)
        if m and ".." not in m.group(2) and "//" not in m.group(2) and not m.group(2).startswith("/"):
            rest = m.group(2)
            url = f"https://res.cloudinary.com/{m.group(1)}/image/upload/{CLOUDINARY_CARD}{rest}"
            # A transformation already in the address would apply after the crop,
            # so the size is only known when there is none.
            segments = rest.split("/")[:-1]
            sized = not any(CLOUDINARY_TRANSFORM.fullmatch(s) for s in segments)
            return url, sized

    return DEFAULT_IMAGE, True


# ---- the card ----

def render_card(event: Event, url: str) -> str:
    def e(value: str) -> str:
        return html.escape(clean_text(value), quote=True)

    title = e(card_title(event))
    description = e(card_description(event))
    image_url, sized = card_image(event.cover_image_url)
    image = e(image_url)
    url = e(url)
    size = ('<meta property="og:image:width" content="1200">'
            '<meta property="og:image:height" content="630">\n') if sized else ""
    return (
        f'{MARKER}<!doctype html><html lang="en"><head><meta charset="utf-8">\n'
        f'<title>{title} · {SITE_NAME}</title>\n'
        f'<meta name="description" content="{description}"><meta name="robots" content="noindex">\n'
        f'<meta property="og:type" content="article"><meta property="og:site_name" content="{SITE_NAME}">\n'
        f'<meta property="og:url" content="{url}"><meta property="og:title" content="{title}">\n'
        f'<meta property="og:description" content="{description}"><meta property="og:image" content="{image}">\n'
        f'{size}'
        f'<meta property="og:image:alt" content="{title}">\n'
        f'<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="{title}">\n'
        f'<meta name="twitter:description" content="{description}"><meta name="twitter:image" content="{image}">\n'
        f'</head><body><h1>{title}</h1><p>{description}</p><a href="{url}">Open on {SITE_NAME}</a></body></html>\n'
    )


def card(event: Event, url: str) -> Response:
    return Response(content=render_card(event, url).encode("utf-8"), status_code=200,
                    media_type="text/html", headers=dict(CARD_HEADERS))


# ---- loading ----

def _story_query(db: Session):
    """Stories with their author in the same SELECT; any other relationship read
    raises instead of running a second query."""
    return db.query(Event).options(
        joinedload(Event.author).raiseload("*"),
        raiseload("*"),
    )


def _story_for_event(db: Session, identifier: str) -> Optional[Event]:
    if identifier.isdigit():
        event_id = int(identifier)
        if event_id > MAX_EVENT_ID:
            return None
        return _story_query(db).filter(Event.id == event_id).first()
    return _story_query(db).filter(Event.slug == identifier).first()


def _story_for_share(db: Session, token: str) -> Optional[Event]:
    return _story_query(db).filter(
        Event.share_token == token,
        Event.share_enabled == True,  # noqa: E712
        Event.is_published == True,  # noqa: E712
        Event.is_deleted == False,  # noqa: E712
    ).first()


def share_link_is_open(event: Event, token: str) -> bool:
    """The conditions GET /share/{token} serves a story on, checked again in Python."""
    if not event.share_enabled or not event.share_token:
        return False
    if not event.is_published or event.is_deleted:
        return False
    if event.share_expires_at and event.share_expires_at < datetime.utcnow():
        return False
    return secrets.compare_digest(str(event.share_token), token)


# ---- routes ----

@router.get("/preview/event/{identifier:path}", include_in_schema=False)
def preview_event(identifier: str, db: Session = Depends(get_db)):
    if not IDENTIFIER.fullmatch(identifier):
        return refusal()
    try:
        event = _story_for_event(db, identifier)
        if event is None or not can_view_event(event, None, db):
            return refusal()
        return card(event, f"{SITE}/event/{identifier}")
    except Exception as exc:
        logger.error(f"link preview failed: {type(exc).__name__}")
        return unavailable()


@router.get("/preview/share/{token:path}", include_in_schema=False)
def preview_share(token: str, db: Session = Depends(get_db)):
    if not SHARE_TOKEN.fullmatch(token):
        return refusal()
    try:
        event = _story_for_share(db, token)
        if event is None or not share_link_is_open(event, token):
            return refusal()
        return card(event, f"{SITE}/share/{token}")
    except Exception as exc:
        logger.error(f"link preview failed: {type(exc).__name__}")
        return unavailable()


@router.get("/preview/{rest:path}", include_in_schema=False)
def preview_unknown(rest: str):
    """Any other preview address gets the same refusal."""
    return refusal()
