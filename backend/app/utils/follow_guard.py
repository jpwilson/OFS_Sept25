"""
The only reader and writer of the follow_asks and user_blocks tables.

The owner creates those tables by hand (backend/migrations/follow_asks_and_blocks.upgrade.sql),
possibly after this code is live. Until then every call here answers as if nobody is
blocked and the number of asks is unknown, and the rest of the request carries on: each
call runs inside a savepoint, so a missing table rolls back only that savepoint and the
session stays usable. Once one call has succeeded in this process the tables exist, and
later calls run without the savepoint.

Reads return a fallback when the tables are missing. Writes that a route cannot do
without (block, unblock) raise TablesMissing, which the route turns into a 503.
"""
import logging
from dataclasses import dataclass
from datetime import datetime
from typing import Callable, Dict, Iterable, List, Optional, Set, Tuple, TypeVar

from sqlalchemy import or_
from sqlalchemy.exc import OperationalError, ProgrammingError
from sqlalchemy.orm import Session

from ..models.follow_ask import FollowAsk
from ..models.user import User
from ..models.user_block import UserBlock

logger = logging.getLogger("ofs.follow_guard")

# A missing table is ProgrammingError on Postgres (undefined_table) and
# OperationalError on SQLite ("no such table").
GUARDED_ERRORS = (ProgrammingError, OperationalError)

ACCEPTED = "accepted"
SHOWN_PENDING = "pending"
SHOWN_REJECTED = "rejected"

T = TypeVar("T")

_tables_ready = False
_warned = False


class TablesMissing(Exception):
    """follow_asks / user_blocks do not exist yet."""


def _run(db: Session, fn: Callable[[], T]) -> T:
    """fn() inside a savepoint until the tables are known to exist; TablesMissing if not."""
    global _tables_ready, _warned
    if _tables_ready:
        return fn()
    db.flush()  # so an unrelated pending change cannot fail inside the savepoint
    try:
        with db.begin_nested():
            result = fn()
    except GUARDED_ERRORS as exc:
        if not _warned:  # once per process
            _warned = True
            logger.warning("follow_asks/user_blocks unavailable (%s): asks are not counted and "
                           "blocking answers 503", type(exc).__name__)
        raise TablesMissing() from exc
    _tables_ready = True
    return result


def _try(db: Session, fn: Callable[[], T], fallback: T) -> T:
    try:
        return _run(db, fn)
    except TablesMissing:
        return fallback


def _insert(db: Session):
    """The dialect's INSERT, which has on_conflict_do_update / do_nothing."""
    if db.get_bind().dialect.name == "postgresql":
        from sqlalchemy.dialects.postgresql import insert
    else:
        from sqlalchemy.dialects.sqlite import insert
    return insert


# -- the pair, seen by the asker ------------------------------------------------------

@dataclass
class PairState:
    """What the new tables say about me (the asker) and another member."""
    available: bool = False
    asks: Optional[int] = None              # my follow_asks.asks towards them, if a row exists
    their_block: Optional[UserBlock] = None  # they blocked me
    i_blocked: bool = False                  # I blocked them


def pair_state(db: Session, me_id: int, other_id: int) -> PairState:
    def read() -> PairState:
        blocks = db.query(UserBlock).filter(or_(
            (UserBlock.blocker_id == me_id) & (UserBlock.blocked_id == other_id),
            (UserBlock.blocker_id == other_id) & (UserBlock.blocked_id == me_id),
        )).all()
        asks = db.query(FollowAsk.asks).filter(
            FollowAsk.follower_id == me_id, FollowAsk.following_id == other_id).scalar()
        return PairState(
            available=True,
            asks=asks,
            their_block=next((b for b in blocks if b.blocker_id == other_id), None),
            i_blocked=any(b.blocker_id == me_id for b in blocks),
        )
    return _try(db, read, PairState())


def asks_used(state: PairState, follow) -> Optional[int]:
    """Asks used by the pair: the follow_asks count; else 1 if a follow row exists that is
    not accepted; else 0. None when the tables are missing."""
    if not state.available:
        return None
    if state.asks is not None:
        return state.asks
    if follow is not None and follow.status != ACCEPTED:
        return 1
    return 0


def record_ask(db: Session, follower_id: int, following_id: int, asks: int) -> bool:
    """Set the pair's count to `asks` (asks used + 1). False when the tables are missing."""
    def write() -> bool:
        insert = _insert(db)
        now = datetime.utcnow()
        stmt = insert(FollowAsk).values(
            follower_id=follower_id, following_id=following_id, asks=asks, last_asked_at=now)
        db.execute(stmt.on_conflict_do_update(
            index_elements=[FollowAsk.follower_id, FollowAsk.following_id],
            set_={"asks": stmt.excluded.asks, "last_asked_at": stmt.excluded.last_asked_at}))
        return True
    return _try(db, write, False)


def keep_asks(db: Session, follower_id: int, following_id: int, asks: int) -> None:
    """Write the pair's count if it has no row yet, so a follow row that is about to be
    deleted still counts."""
    def write() -> None:
        insert = _insert(db)
        db.execute(insert(FollowAsk).values(
            follower_id=follower_id, following_id=following_id, asks=asks,
            last_asked_at=datetime.utcnow(),
        ).on_conflict_do_nothing(index_elements=[FollowAsk.follower_id, FollowAsk.following_id]))
    _try(db, write, None)


def forget_asks(db: Session, follower_id: int, following_id: int) -> None:
    """Delete the pair's count (the request was accepted)."""
    _try(db, lambda: db.query(FollowAsk).filter(
        FollowAsk.follower_id == follower_id, FollowAsk.following_id == following_id,
    ).delete(synchronize_session=False), None)


def ask_numbers(db: Session, following_id: int, follower_ids: Iterable[int]) -> Optional[Dict[int, int]]:
    """{follower_id: asks} for requests to following_id; None when the tables are missing."""
    ids = list(set(follower_ids))
    if not ids:
        return {}
    return _try(db, lambda: dict(db.query(FollowAsk.follower_id, FollowAsk.asks).filter(
        FollowAsk.following_id == following_id, FollowAsk.follower_id.in_(ids)).all()), None)


# -- what a blocked member is shown ----------------------------------------------------

def show_request(db: Session, block: UserBlock, value: Optional[str]) -> None:
    def write() -> None:
        block.request_shown = value
        db.flush()
    _run(db, write)


def clear_shown_request(db: Session, blocker_id: int, blocked_id: int) -> Optional[str]:
    """Clear blocked_id's shown request to blocker_id; the value it had (None if none)."""
    def write() -> Optional[str]:
        block = db.query(UserBlock).filter(
            UserBlock.blocker_id == blocker_id, UserBlock.blocked_id == blocked_id).first()
        if block is None or block.request_shown is None:
            return None
        previous = block.request_shown
        block.request_shown = None
        db.flush()
        return previous
    return _try(db, write, None)


def shown_request(db: Session, blocker_id: int, blocked_id: int) -> Optional[str]:
    return _try(db, lambda: db.query(UserBlock.request_shown).filter(
        UserBlock.blocker_id == blocker_id, UserBlock.blocked_id == blocked_id).scalar(), None)


def shown_pending_requests(db: Session, blocked_id: int) -> List[Tuple[UserBlock, User, Optional[datetime]]]:
    """(block, blocker, last asked) for each member who blocked blocked_id while
    blocked_id's request to them shows as pending."""
    return _try(db, lambda: db.query(UserBlock, User, FollowAsk.last_asked_at).join(
        User, User.id == UserBlock.blocker_id,
    ).outerjoin(FollowAsk, (FollowAsk.follower_id == UserBlock.blocked_id)
                & (FollowAsk.following_id == UserBlock.blocker_id)).filter(
        UserBlock.blocked_id == blocked_id, UserBlock.request_shown == SHOWN_PENDING,
    ).all(), [])


def blockers_among(db: Session, blocked_id: int, user_ids: Iterable[int]) -> Set[int]:
    """Which of user_ids have blocked blocked_id (empty when the tables are missing)."""
    ids = list(set(user_ids))
    if not ids:
        return set()
    return _try(db, lambda: {row[0] for row in db.query(UserBlock.blocker_id).filter(
        UserBlock.blocked_id == blocked_id, UserBlock.blocker_id.in_(ids)).all()}, set())


# -- the blocker's side ---------------------------------------------------------------

def find_block(db: Session, blocker_id: int, blocked_id: int) -> Optional[UserBlock]:
    """Raises TablesMissing."""
    return _run(db, lambda: db.query(UserBlock).filter(
        UserBlock.blocker_id == blocker_id, UserBlock.blocked_id == blocked_id).first())


def add_block(db: Session, blocker_id: int, blocked_id: int, request_shown: Optional[str]) -> UserBlock:
    """Raises TablesMissing."""
    def write() -> UserBlock:
        block = UserBlock(blocker_id=blocker_id, blocked_id=blocked_id,
                          request_shown=request_shown, created_at=datetime.utcnow())
        db.add(block)
        db.flush()
        return block
    return _run(db, write)


def remove_block(db: Session, blocker_id: int, blocked_id: int) -> None:
    """Delete the block and blocked_id's count of asks to blocker_id. Raises TablesMissing."""
    def write() -> None:
        db.query(UserBlock).filter(
            UserBlock.blocker_id == blocker_id, UserBlock.blocked_id == blocked_id,
        ).delete(synchronize_session=False)
        db.query(FollowAsk).filter(
            FollowAsk.follower_id == blocked_id, FollowAsk.following_id == blocker_id,
        ).delete(synchronize_session=False)
    _run(db, write)


def blocked_people(db: Session, blocker_id: int) -> List[Tuple[UserBlock, User]]:
    """(block, blocked member), newest first; empty when the tables are missing."""
    return _try(db, lambda: db.query(UserBlock, User).join(
        User, User.id == UserBlock.blocked_id,
    ).filter(UserBlock.blocker_id == blocker_id).order_by(
        UserBlock.created_at.desc(), UserBlock.id.desc()).all(), [])
