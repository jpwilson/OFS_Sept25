from datetime import datetime

from sqlalchemy import CheckConstraint, Column, DateTime, ForeignKey, Index, Integer, String, UniqueConstraint

from ..core.database import Base


class UserBlock(Base):
    """blocker_id has blocked blocked_id. Read and written only through
    app/utils/follow_guard.py.

    request_shown is how blocked_id's own request to blocker_id looks to blocked_id while
    the block lasts ('pending', 'rejected' or none)."""
    __tablename__ = "user_blocks"

    id = Column(Integer, primary_key=True)
    blocker_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    blocked_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    request_shown = Column(String(10), nullable=True)

    __table_args__ = (
        UniqueConstraint("blocker_id", "blocked_id", name="user_blocks_pair_key"),
        CheckConstraint("blocker_id <> blocked_id", name="user_blocks_not_self"),
        CheckConstraint("request_shown IN ('pending','rejected')", name="user_blocks_request_shown_check"),
        Index("ix_user_blocks_blocked_id", "blocked_id"),
    )
