"""
Shared set-up for the privacy tests: an in-memory SQLite database built from the
SQLAlchemy models, so no Postgres or network is needed.

    cd backend && .venv/bin/python -m unittest discover -s tests -v
"""
from datetime import datetime

from sqlalchemy import create_engine, event
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool


# Shim: let SQLite create the Postgres-only UUID column on users.
@compiles(UUID, "sqlite")
def _uuid_on_sqlite(type_, compiler, **kw):
    return "CHAR(36)"


from app.core.database import Base  # noqa: E402
import app.models  # noqa: E402,F401  (registers every table for create_all)
from app.models.user import User  # noqa: E402
from app.models.event import Event  # noqa: E402
from app.models.follow import Follow  # noqa: E402


def make_engine(savepoints=False):
    """savepoints=True makes Session.begin_nested() work as on Postgres. It is off by
    default because it lets only one session use the shared connection at a time."""
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    if savepoints:
        _real_sqlite_transactions(engine)
    Base.metadata.create_all(engine)
    return engine


def _real_sqlite_transactions(engine):
    """pysqlite starts transactions late, so a SAVEPOINT (Session.begin_nested) can run
    outside one and its RELEASE commits. Let SQLAlchemy emit BEGIN itself instead (the
    recipe in SQLAlchemy's SQLite dialect notes)."""
    @event.listens_for(engine, "connect")
    def _no_pysqlite_begin(dbapi_connection, connection_record):
        dbapi_connection.isolation_level = None

    @event.listens_for(engine, "begin")
    def _begin(conn):
        conn.exec_driver_sql("BEGIN")


def make_session(savepoints=False):
    return sessionmaker(bind=make_engine(savepoints))()


def add_user(db, username, **kw):
    """A member with an active paid plan (so their stories are visible)."""
    kw.setdefault("subscription_tier", "premium")
    kw.setdefault("subscription_status", "active")
    user = User(email=f"{username}@example.com", username=username, **kw)
    db.add(user)
    db.flush()
    return user


def add_follow(db, follower, following, status="accepted", **kw):
    follow = Follow(follower_id=follower.id, following_id=following.id, status=status, **kw)
    db.add(follow)
    db.flush()
    return follow


def add_event(db, author, title, privacy_level="public", **kw):
    kw.setdefault("is_published", True)
    kw.setdefault("is_deleted", False)
    event = Event(
        title=title,
        author_id=author.id,
        start_date=kw.pop("start_date", datetime(2026, 1, 1)),
        privacy_level=privacy_level,
        **kw,
    )
    db.add(event)
    db.flush()
    return event
