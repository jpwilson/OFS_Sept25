from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from pydantic import BaseModel, EmailStr
from typing import Optional
from datetime import datetime

from ..core.database import get_db
from ..core.deps import get_current_user
from ..models.user import User
from ..models.event import Event
from ..models.share_token import ShareToken
from ..schemas.event import ShareLinkCreate
from ..services.email_service import send_event_share_email
from . import share_links
from .invitations import (
    MAX_INVITATION_EMAILS_PER_DAY,
    MAX_PERSONAL_MESSAGE_LENGTH,
    check_invitation_email_quota,
    contains_link,
    inviter_name_for_email,
)

router = APIRouter(prefix="/email", tags=["email"])

SITE_URL = "https://www.ourfamilysocials.com"
# A story emailed without a live share link gets one for the longest time a
# member can choose when making a link themselves.
EMAILED_SHARE_LINK_DAYS = 5


class ShareEventRequest(BaseModel):
    event_id: int
    recipient_email: EmailStr
    personal_message: Optional[str] = None


class ShareEventResponse(BaseModel):
    success: bool
    message: str
    share_url: Optional[str] = None


class ShareTokenResponse(BaseModel):
    token: str
    share_url: str
    expires_at: datetime


def _checked_personal_message(message: Optional[str]) -> Optional[str]:
    """The optional note as plain text: at most 500 characters and no links (422 otherwise)."""
    message = (message or "").strip()
    if not message:
        return None
    if len(message) > MAX_PERSONAL_MESSAGE_LENGTH:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Your message is too long. Please keep it to {MAX_PERSONAL_MESSAGE_LENGTH} characters or fewer."
        )
    if contains_link(message):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Links are not allowed in the message. The email already includes the link to your story."
        )
    return message


def _story_the_member_may_share(event_id: int, current_user: User, db: Session) -> Event:
    """The story, if this member may share it: the same conditions and answers as
    share_links.create_share_link."""
    event = db.query(Event).filter(
        Event.id == event_id,
        Event.is_deleted == False
    ).first()
    if not event:
        raise HTTPException(status_code=404, detail="Event not found")
    if event.author_id != current_user.id:
        raise HTTPException(status_code=403, detail="Only the event author can create share links")
    if not event.is_published:
        raise HTTPException(status_code=400, detail="Cannot share unpublished events")
    return event


def _count_email_against_daily_allowance(current_user: User, db: Session):
    """One send against the daily allowance that invitation emails also use (429 when used up)."""
    try:
        check_invitation_email_quota(current_user.id, db)
    except HTTPException as e:
        if e.status_code != 429:
            raise
        raise HTTPException(
            status_code=429,
            detail=f"You can send up to {MAX_INVITATION_EMAILS_PER_DAY} emails a day, counting "
                   "invitations and shared stories together. Please try again tomorrow."
        )


def _live_share_link(event: Event, current_user: User, db: Session) -> Event:
    """The story with a share link that works: its current one if that has not
    expired, otherwise a new one made by create_share_link."""
    has_live_link = (
        event.share_enabled
        and event.share_token
        and (event.share_expires_at is None or event.share_expires_at > datetime.utcnow())
    )
    if not has_live_link:
        share_links.create_share_link(
            event.id,
            ShareLinkCreate(expires_in_days=EMAILED_SHARE_LINK_DAYS),
            current_user=current_user,
            db=db
        )
    return event


@router.post("/share-event", response_model=ShareEventResponse)
def share_event_via_email(
    request: ShareEventRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Email the story's own share link (/share/<token>) to someone.

    Only the author may send it, on the same terms as making a share link. The
    email goes to an address the member types, so each send counts against the
    same daily allowance as invitation emails, and the personal message is short
    plain text with no links. The recipient and the message are never logged.
    """
    personal_message = _checked_personal_message(request.personal_message)

    event = _story_the_member_may_share(request.event_id, current_user, db)

    _count_email_against_daily_allowance(current_user, db)

    event = _live_share_link(event, current_user, db)
    share_url = f"{SITE_URL}/share/{event.share_token}"

    result = send_event_share_email(
        to_email=request.recipient_email,
        from_name=inviter_name_for_email(current_user),
        event_title=event.title,
        share_url=share_url,
        personal_message=personal_message,
        link_expires_at=event.share_expires_at
    )

    if "error" in result and result["error"] != "No API key configured":
        # The link stays in place, so the member can still copy it and send it.
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="We couldn't send the email just now. Your share link still works, "
                   "so you can copy it and send it yourself, or try again in a few minutes."
        )

    return ShareEventResponse(
        success=True,
        message=f"Event shared with {request.recipient_email}",
        share_url=share_url
    )


@router.post("/create-share-link", response_model=ShareTokenResponse)
def create_share_link(
    event_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Create a shareable link for an event (without sending email)"""

    # Get the event
    event = db.query(Event).filter(Event.id == event_id).first()
    if not event:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Event not found"
        )

    # Check if user owns the event
    if event.user_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only share your own events"
        )

    # Create a share token
    share_token = ShareToken.create_for_event(
        event_id=event.id,
        user_id=current_user.id,
        days_valid=7
    )
    db.add(share_token)
    db.commit()
    db.refresh(share_token)

    share_url = f"https://www.ourfamilysocials.com/shared/{share_token.token}"

    return ShareTokenResponse(
        token=share_token.token,
        share_url=share_url,
        expires_at=share_token.expires_at
    )


@router.get("/validate-token/{token}")
def validate_share_token(
    token: str,
    db: Session = Depends(get_db)
):
    """Validate a share token and return event info"""

    share_token = db.query(ShareToken).filter(ShareToken.token == token).first()

    if not share_token:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Share link not found"
        )

    if not share_token.is_valid():
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail="This share link has expired"
        )

    # Record the view
    share_token.record_view()
    db.commit()

    # Get event info
    event = share_token.event
    creator = share_token.created_by

    return {
        "valid": True,
        "event_id": event.id,
        "event_title": event.title,
        "event_slug": event.slug,
        "creator_username": creator.username,
        "creator_display_name": creator.display_name,
        "expires_at": share_token.expires_at.isoformat()
    }
