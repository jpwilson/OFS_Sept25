"""
What other people did on the member's stories, for the Activity section of
Notifications and the bell (docs: scratchpad plan/ACTIVITY-CONTRACT.md). Read-only,
and no table of its own: each kind is a row that already has a created_at.

    GET /users/me/activity?limit=40&before=<iso>  -> {items, has_more}
    activity_count(db, me, since)                 -> int, at most COUNT_CAP
                                                     (notification-counts?activity_since=)

Kinds: comment, reply, like, photo_comment, photo_like, follow (KINDS).

Rules for every kind:
  - never the member's own actions, never anyone they muted;
  - only published stories that are not in the trash;
  - the last WINDOW_DAYS days, newest first;
  - a reply only while the member may still open its story (audience_filter and
    active_author_filter: the SQL form of can_view_event, so no query per item);
  - one item per row: a reply to the member's comment on their own story is a
    reply, not also a comment.

Queries: the list makes one per kind (six), each ORDER BY created_at DESC with a
LIMIT; the count is a single UNION ALL with a LIMIT. Mutes and the audience rule go
in as subqueries, so neither adds a round trip.

Dates: the database holds naive UTC. `at` goes out as ISO 8601 ending in Z with the
stored microseconds, so a page that sends an item's `at` back as `before` loses
nothing in the same second.
"""
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, aliased

from ..core.database import get_db
from ..core.deps import get_current_user
from ..models.comment import Comment
from ..models.event import Event
from ..models.event_image import EventImage
from ..models.follow import Follow
from ..models.like import Like
from ..models.media_comment import MediaComment
from ..models.media_like import MediaLike
from ..models.user import User
from ..models.user_mute import UserMute
from ..utils.privacy import active_author_filter, audience_filter

router = APIRouter(prefix="/users", tags=["activity"])

WINDOW_DAYS = 60
DEFAULT_LIMIT = 40
MAX_LIMIT = 100
EXCERPT_CHARS = 140
COUNT_CAP = 99
KINDS = ("comment", "reply", "like", "photo_comment", "photo_like", "follow")


def naive_utc(dt: datetime) -> datetime:
    """A parsed query datetime as the naive UTC the database stores."""
    if dt.tzinfo is not None:
        dt = dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt


def iso_z(dt: datetime) -> str:
    return naive_utc(dt).isoformat() + "Z"


def excerpt(text: Optional[str]) -> str:
    """The first EXCERPT_CHARS characters as one line, with an ellipsis if cut."""
    text = " ".join((text or "").split())
    if len(text) <= EXCERPT_CHARS:
        return text
    return text[:EXCERPT_CHARS].rstrip() + "…"


def _source(kind: str, db: Session, me: User, listing: bool):
    """One kind's query, with its own rules but not the time or mute filters.

    Returns (query, row_id, created_at, actor_id). With listing=False the query
    selects only the row id (for the count)."""
    actor = aliased(User)
    content = image_id = None
    on_event = True

    if kind in ("comment", "reply"):
        row, created, actor_id, content = Comment.id, Comment.created_at, Comment.author_id, Comment.content
        parent = aliased(Comment)
        select_from = Comment
    elif kind == "like":
        row, created, actor_id = Like.id, Like.created_at, Like.user_id
        select_from = Like
    elif kind == "photo_comment":
        row, created, actor_id, content = MediaComment.id, MediaComment.created_at, MediaComment.author_id, MediaComment.content
        image_id = EventImage.id
        select_from = MediaComment
    elif kind == "photo_like":
        row, created, actor_id = MediaLike.id, MediaLike.created_at, MediaLike.user_id
        image_id = EventImage.id
        select_from = MediaLike
    elif kind == "follow":
        row, created, actor_id = Follow.id, Follow.created_at, Follow.follower_id
        select_from = Follow
        on_event = False
    else:  # pragma: no cover
        raise ValueError(kind)

    if listing:
        cols = [
            row.label("row_id"), created.label("at"),
            actor.id.label("actor_id"), actor.username.label("actor_username"),
            actor.full_name.label("actor_full_name"), actor.display_name.label("actor_display_name"),
            actor.avatar_url.label("actor_avatar_url"),
        ]
        if on_event:
            cols += [Event.id.label("event_id"), Event.slug.label("event_slug"),
                     Event.title.label("event_title"), Event.cover_image_url.label("event_cover")]
        if content is not None:
            cols.append(content.label("content"))
        if image_id is not None:
            cols.append(image_id.label("image_id"))
    else:
        cols = [row.label("row_id")]

    q = db.query(*cols).select_from(select_from)

    if kind == "comment":
        # someone else's comment on my story, unless it answers a comment of mine
        q = (q.join(Event, Comment.event_id == Event.id)
              .outerjoin(parent, Comment.parent_id == parent.id)
              .filter(Event.author_id == me.id,
                      or_(parent.id.is_(None), parent.author_id != me.id)))
    elif kind == "reply":
        # someone else's answer to my comment, on any story I may still open
        q = (q.join(parent, Comment.parent_id == parent.id)
              .join(Event, Comment.event_id == Event.id)
              .filter(parent.author_id == me.id))
        q = active_author_filter(q, me).filter(audience_filter(me, db))
    elif kind == "like":
        q = q.join(Event, Like.event_id == Event.id).filter(Event.author_id == me.id)
    elif kind in ("photo_comment", "photo_like"):
        model = MediaComment if kind == "photo_comment" else MediaLike
        q = (q.join(EventImage, model.event_image_id == EventImage.id)
              .join(Event, EventImage.event_id == Event.id)
              .filter(Event.author_id == me.id))
    elif kind == "follow":
        q = q.filter(Follow.following_id == me.id, Follow.status == "accepted")

    if on_event:
        q = q.filter(Event.is_published == True, Event.is_deleted.isnot(True))  # noqa: E712
    if listing:
        q = q.join(actor, actor_id == actor.id)
    return q, row, created, actor_id


def _filtered(kind, db, me, listing, after, before=None, strictly_after=False):
    """_source plus the rules every kind shares: not me, not muted, inside the time range."""
    q, row, created, actor_id = _source(kind, db, me, listing)
    muted = select(UserMute.muted_user_id).where(UserMute.muter_id == me.id)
    q = q.filter(
        actor_id != me.id,
        actor_id.notin_(muted),
        created > after if strictly_after else created >= after,
    )
    if before is not None:
        q = q.filter(created < before)
    return q, row, created


def _item(kind: str, r) -> dict:
    m = r._mapping
    return {
        "id": f"{kind}:{m['row_id']}",
        "kind": kind,
        "at": iso_z(m["at"]),
        "actor": {
            "id": m["actor_id"],
            "username": m["actor_username"],
            "full_name": m["actor_full_name"] or m["actor_display_name"],
            "avatar_url": m["actor_avatar_url"],
        },
        "event": None if kind == "follow" else {
            "id": m["event_id"],
            "slug": m["event_slug"],
            "title": m["event_title"],
            "cover_image_url": m["event_cover"],
        },
        "comment": {"id": m["row_id"], "excerpt": excerpt(m["content"])}
        if kind in ("comment", "reply", "photo_comment") else None,
        "image_id": m["image_id"] if kind in ("photo_comment", "photo_like") else None,
    }


def list_activity(db: Session, me: User, limit: int = DEFAULT_LIMIT,
                  before: Optional[datetime] = None, now: Optional[datetime] = None) -> dict:
    now = now or datetime.utcnow()
    since = now - timedelta(days=WINDOW_DAYS)
    before = naive_utc(before) if before is not None else None
    rows = []
    for kind in KINDS:
        q, row, created = _filtered(kind, db, me, True, since, before)
        for r in q.order_by(created.desc(), row.desc()).limit(limit + 1).all():
            rows.append((r._mapping["at"], KINDS.index(kind), r._mapping["row_id"], kind, r))
    # newest first; equal times in a fixed order so pages never shuffle
    rows.sort(key=lambda x: (x[0], -x[1], x[2]), reverse=True)
    return {
        "items": [_item(kind, r) for _, _, _, kind, r in rows[:limit]],
        "has_more": len(rows) > limit,
    }


def activity_count(db: Session, me: User, since: datetime,
                   now: Optional[datetime] = None, cap: int = COUNT_CAP) -> int:
    """Activity items newer than `since` (and inside the window), at most `cap`. One query."""
    now = now or datetime.utcnow()
    since = max(naive_utc(since), now - timedelta(days=WINDOW_DAYS))
    first, *rest = [_filtered(kind, db, me, False, since, strictly_after=True)[0] for kind in KINDS]
    capped = first.union_all(*rest).limit(cap).subquery()
    return db.query(func.count()).select_from(capped).scalar() or 0


@router.get("/me/activity")
def get_my_activity(
    limit: int = Query(DEFAULT_LIMIT, ge=1, le=MAX_LIMIT),
    before: Optional[datetime] = Query(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Comments, replies, likes, photo comments and likes, and new followers from the
    last WINDOW_DAYS days, newest first. `before` pages back (strictly older)."""
    return list_activity(db, current_user, limit=limit, before=before)
