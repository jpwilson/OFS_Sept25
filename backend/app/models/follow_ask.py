from datetime import datetime

from sqlalchemy import CheckConstraint, Column, DateTime, ForeignKey, Integer, SmallInteger, text

from ..core.database import Base


class FollowAsk(Base):
    """How many times follower_id has asked to follow following_id (withdrawn asks count).

    Read and written only through app/utils/follow_guard.py. Deleted when a request is
    accepted and when the person asked unblocks the asker."""
    __tablename__ = "follow_asks"

    follower_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, autoincrement=False)
    following_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, autoincrement=False)
    asks = Column(SmallInteger, nullable=False, default=0, server_default=text("0"))
    last_asked_at = Column(DateTime, nullable=False, default=datetime.utcnow)

    __table_args__ = (
        CheckConstraint("asks >= 0", name="follow_asks_asks_check"),
    )
